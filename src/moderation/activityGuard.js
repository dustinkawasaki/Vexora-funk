import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from "discord.js";
import { getGuildEnv, getGuildSettings, saveGuildSettings } from "../config/guildConfig.js";

const messageWindows = new Map();
const guildMessageWindows = new Map();
const joinWindows = new Map();
const alertCooldowns = new Map();

async function alert(guild, env, title, description) {
  const channelId = env.LOG_CHANNEL_ID;
  if (!channelId) return;
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased()) return;
  await channel.send({
    embeds: [new EmbedBuilder().setColor(0xf59e0b).setTitle(title).setDescription(description).setTimestamp()],
    allowedMentions: { parse: [] },
  }).catch(() => null);
}

function lockdownButtons(guildId) {
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`vexsec:unlockserver:${guildId}`).setLabel("Server freigeben").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`vexsec:keepserver:${guildId}`).setLabel("Schreibsperre beibehalten").setStyle(ButtonStyle.Secondary),
  )];
}

const MODERATION_PERMISSION_BITS =
  (1n << 3n)  | // Administrator
  (1n << 1n)  | // Kick Members
  (1n << 2n)  | // Ban Members
  (1n << 4n)  | // Manage Channels
  (1n << 5n)  | // Manage Guild
  (1n << 13n) | // Manage Messages
  (1n << 28n) | // Manage Roles
  (1n << 29n) | // Manage Webhooks
  (1n << 34n) | // Manage Threads
  (1n << 40n);  // Moderate Members

async function pauseModeratorRoles(guild, member, settings, cause) {
  if (member.id === guild.ownerId) return { skipped: "server_owner", roleIds: [] };
  settings.securityLockouts = settings.securityLockouts || {};
  const existing = settings.securityLockouts[member.id];
  if (existing) return { already: true, roleIds: existing.roleIds || [] };

  const botMember = guild.members.me || await guild.members.fetchMe().catch(() => null);
  if (!botMember?.permissions?.has("ManageRoles")) return { skipped: "bot_missing_manage_roles", roleIds: [] };

  const dangerousRoles = [...member.roles.cache.values()].filter(role =>
    role.id !== guild.id && !role.managed && (BigInt(role.permissions.bitfield) & MODERATION_PERMISSION_BITS) !== 0n
  );
  if (!dangerousRoles.length) return { skipped: "no_moderation_roles", roleIds: [] };

  const botTop = botMember.roles.highest.position;
  if (dangerousRoles.some(role => role.position >= botTop)) {
    return { skipped: "role_above_bot", roleIds: [] };
  }

  const roleIds = dangerousRoles.map(role => role.id);
  const lock = {
    roleIds,
    lockedAt: new Date().toISOString(),
    decision: "pending",
    cause: String(cause || "Nachrichten-Spam").slice(0, 100),
    source: "activity_guard",
    status: "applying",
  };
  settings.securityLockouts[member.id] = lock;
  await saveGuildSettings(guild.id, settings, guild.ownerId);

  try {
    await member.roles.remove(roleIds, "VEXORA SECURITY: Moderationsrechte wegen bestätigtem Einzelkonto-Spam vorübergehend pausiert");
  } catch (error) {
    delete settings.securityLockouts[member.id];
    await saveGuildSettings(guild.id, settings, guild.ownerId).catch(() => null);
    throw error;
  }

  lock.status = "pending";
  await saveGuildSettings(guild.id, settings, guild.ownerId);
  return { roleIds, roles: dangerousRoles.map(role => role.name), paused: true };
}

async function notifyOwnerAboutRoleLockout(guild, member, lockout, details) {
  if (!lockout?.paused) return false;
  const owner = await guild.fetchOwner().catch(() => null);
  if (!owner) return false;
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`vexsec:unlock:${guild.id}:${member.id}`).setLabel("Rechte wiederherstellen").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`vexsec:keep:${guild.id}:${member.id}`).setLabel("Rechte pausiert lassen").setStyle(ButtonStyle.Danger),
  );
  const content = [
    "🚨 **VEXORA SECURITY – MODERATIONSRECHTE PAUSIERT**",
    `Server: **${guild.name}**`,
    `Mitglied: <@${member.id}> (${member.user.tag})`,
    `Auslöser: **${details}**`,
    "",
    "VEXORA hat die verwaltbaren Rollen mit Moderations- oder Verwaltungsrechten vorübergehend entfernt.",
    "Die ursprünglichen Rollen-IDs wurden gespeichert.",
    "",
    "**Soll diese Person ihre Rechte zurückbekommen?**",
    "Nur du als tatsächlicher Serverbesitzer kannst die Entscheidung treffen.",
  ].join("\n");
  await owner.send({ content, components: [row], allowedMentions: { parse: [] } });
  return true;
}

async function lockServerTextChannels(guild, settings, cause, details) {
  if (settings.serverLockdown?.active) return { alreadyActive: true, locked: settings.serverLockdown.channels?.length || 0 };
  const channels = await guild.channels.fetch().catch(() => null);
  if (!channels) throw new Error("Kanalliste konnte nicht geladen werden.");
  const textChannels = [...channels.values()].filter(channel =>
    channel && [0, 5, 15, 16].includes(channel.type) && channel.permissionOverwrites
  );
  const snapshots = textChannels.map(channel => {
    const overwrite = channel.permissionOverwrites.cache.get(guild.id);
    return {
      id: channel.id,
      hadOverwrite: Boolean(overwrite),
      allow: String(overwrite?.allow?.bitfield ?? 0n),
      deny: String(overwrite?.deny?.bitfield ?? 0n),
    };
  });

  // Save the original permissions before changing anything, so the owner can always undo the lockdown.
  settings.serverLockdown = {
    active: true,
    cause,
    details: String(details || "").slice(0, 500),
    createdAt: new Date().toISOString(),
    channels: snapshots,
    applied: [],
  };
  await saveGuildSettings(guild.id, settings, guild.ownerId);

  let locked = 0;
  for (const channel of textChannels) {
    try {
      await channel.permissionOverwrites.edit(guild.id, {
        SendMessages: false,
        SendMessagesInThreads: false,
        CreatePublicThreads: false,
        CreatePrivateThreads: false,
      }, { reason: `VEXORA Schutzmaßnahme: ${cause}` });
      settings.serverLockdown.applied.push(channel.id);
      locked++;
    } catch (error) {
      console.error("VEXORA: Kanal konnte nicht gesperrt werden:", channel.id, error.message);
    }
  }
  settings.serverLockdown.lockedCount = locked;
  if (locked === 0) delete settings.serverLockdown;
  await saveGuildSettings(guild.id, settings, guild.ownerId);

  let ownerNotified = false;
  const owner = await guild.fetchOwner().catch(() => null);
  if (owner) {
    const message = [
      "🚨 **VEXORA SECURITY – SCHUTZVORFALL**",
      `Server: **${guild.name}**`,
      `Auslöser: **${cause}**`,
      details,
      "",
      locked > 0
        ? `VEXORA hat ${locked} von ${textChannels.length} Textkanälen für @everyone vorübergehend gesperrt.`
        : "⚠️ VEXORA konnte keinen Kanal sperren. Bitte prüfe, ob der Bot die Discord-Berechtigung „Kanäle verwalten“ besitzt.",
      "Vorhandene Staff-Ausnahmen bleiben bestehen, sofern sie über eigene Rollenberechtigungen gesetzt sind.",
      locked > 0 ? "**Nur du als Serverbesitzer kannst die Sperre über die Schaltfläche wieder aufheben.**" : "",
    ].filter(Boolean).join("\n");
    await owner.send({ content: message.slice(0, 1900), components: locked > 0 ? lockdownButtons(guild.id) : [], allowedMentions: { parse: [] } })
      .then(() => { ownerNotified = true; })
      .catch(error => console.error("VEXORA: Besitzer-DM zur Schutzmaßnahme fehlgeschlagen:", error.message));
  }
  return { locked, total: textChannels.length, ownerNotified, alreadyActive: false };
}

export function attachActivityGuard(client) {
  client.on("messageCreate", async message => {
    if (!message.inGuild() || message.author.bot) return;
    try {
      const env = await getGuildEnv(message.guildId);
      if (env.VEXORA_SPAM_ENABLED !== "true") return;

      const now = Date.now();
      const userKey = `${message.guildId}:${message.author.id}`;
      const userRecent = (messageWindows.get(userKey) || []).filter(time => now - time < 5_000);
      userRecent.push(now);
      messageWindows.set(userKey, userRecent);

      const guildRecent = (guildMessageWindows.get(message.guildId) || []).filter(entry => now - entry.at < 5_000);
      guildRecent.push({ at: now, userId: message.author.id });
      guildMessageWindows.set(message.guildId, guildRecent);

      const uniqueAuthors = new Set(guildRecent.map(entry => entry.userId)).size;
      const singleUserFlood = userRecent.length >= 15;
      const serverFlood = guildRecent.length >= 35 && uniqueAuthors >= 4;
      if (!singleUserFlood && !serverFlood) return;

      const settings = await getGuildSettings(message.guildId);
      const cooldownKey = `spam:${message.guildId}`;
      if (now - (alertCooldowns.get(cooldownKey) || 0) < 60_000) return;
      alertCooldowns.set(cooldownKey, now);

      const detail = singleUserFlood
        ? `Ein Konto hat ${userRecent.length} Nachrichten in 5 Sekunden gesendet (Mitglied-ID: ${message.author.id}).`
        : `${guildRecent.length} Nachrichten von ${uniqueAuthors} Konten in 5 Sekunden erkannt.`;

      // Only a clearly identified single-account flood can trigger a staff-role pause.
      // A multi-account flood or join raid has no reliable individual moderator suspect.
      let roleLockout = null;
      if (singleUserFlood) {
        const member = message.member || await message.guild.members.fetch(message.author.id).catch(() => null);
        if (member) {
          roleLockout = await pauseModeratorRoles(message.guild, member, settings, "Einzelkonto-Spam");
          if (roleLockout.paused) {
            const ownerNotified = await notifyOwnerAboutRoleLockout(
              message.guild,
              member,
              roleLockout,
              `${userRecent.length} Nachrichten in 5 Sekunden`
            ).catch(error => {
              console.error("VEXORA: Besitzer-DM zur Rechte-Sperre fehlgeschlagen:", error.message);
              return false;
            });
            await alert(
              message.guild,
              env,
              "VEXORA – Moderationsrechte pausiert",
              `Einzelkonto-Spam von Mitglied ${member.id}. Pausierte Rollen: ${roleLockout.roles.join(", ")}. Besitzer-DM: ${ownerNotified ? "gesendet" : "nicht zugestellt"}.`
            );
          }
        }
      }

      if (settings.serverLockdown?.active) return;
      const result = await lockServerTextChannels(message.guild, settings, "Nachrichten-Spam", detail);
      await alert(message.guild, env, "VEXORA – Spam-Notfallsperre", `${detail}\nSchreibsperre: ${result.locked ?? 0} Kanäle. Besitzer-DM: ${result.ownerNotified ? "gesendet" : "nicht zugestellt"}.`);
    } catch (error) {
      console.error("VEXORA: Spam-Schutz fehlgeschlagen:", error.message);
    }
  });

  client.on("guildMemberAdd", async member => {
    try {
      const env = await getGuildEnv(member.guild.id);
      if (env.VEXORA_RAID_ENABLED !== "true") return;

      const now = Date.now();
      const recent = (joinWindows.get(member.guild.id) || []).filter(time => now - time < 15_000);
      recent.push(now);
      joinWindows.set(member.guild.id, recent);
      if (recent.length < 6) return;

      const cooldownKey = `raid:${member.guild.id}`;
      if (now - (alertCooldowns.get(cooldownKey) || 0) < 60_000) return;
      alertCooldowns.set(cooldownKey, now);

      const settings = await getGuildSettings(member.guild.id);
      if (settings.serverLockdown?.active) return;
      const detail = `${recent.length} Beitritte innerhalb von 15 Sekunden erkannt.`;
      const result = await lockServerTextChannels(member.guild, settings, "Join-Raid", detail);
      await alert(member.guild, env, "VEXORA – Raid-Notfallsperre", `${detail}\nSchreibsperre: ${result.locked ?? 0} Kanäle. Besitzer-DM: ${result.ownerNotified ? "gesendet" : "nicht zugestellt"}.`);
    } catch (error) {
      console.error("VEXORA: Raid-Schutz fehlgeschlagen:", error.message);
    }
  });
}
