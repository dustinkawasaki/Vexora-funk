import { ActionRowBuilder, AuditLogEvent, ButtonBuilder, ButtonStyle, EmbedBuilder, Events } from "discord.js";
import { getGuildEnv, getGuildSettings, saveGuildSettings } from "../config/guildConfig.js";

const userMessageWindows = new Map();
const guildMessageWindows = new Map();
const joinWindows = new Map();
const alertCooldowns = new Map();
const destructiveAuditWindows = new Map();

function lockdownButtons(guildId) {
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`vexsec:unlockserver:${guildId}`).setLabel("Server freigeben").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`vexsec:keepserver:${guildId}`).setLabel("Schreibsperre beibehalten").setStyle(ButtonStyle.Secondary),
  )];
}

async function alert(guild, env, title, description, components = []) {
  const channelId = env.LOG_CHANNEL_ID;
  if (!channelId) return;
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased()) return;
  await channel.send({
    embeds: [new EmbedBuilder().setColor(0xf59e0b).setTitle(title).setDescription(description.slice(0, 3900)).setTimestamp()],
    components,
    allowedMentions: { parse: [] },
  }).catch(error => console.error("VEXORA: Sicherheitsmeldung konnte nicht gesendet werden:", error.message));
}

async function lockServerTextChannels(guild, settings, cause, details) {
  if (settings.serverLockdown?.active) {
    return { alreadyActive: true, locked: settings.serverLockdown.lockedCount || settings.serverLockdown.channels?.length || 0, total: settings.serverLockdown.channels?.length || 0 };
  }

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

  // Save every original @everyone overwrite before applying any lockdown.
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
  if (owner && locked > 0) {
    const message = [
      "🚨 **VEXORA SECURITY – RAID-SCHUTZ**",
      `Server: **${guild.name}**`,
      `Auslöser: **${cause}**`,
      details,
      "",
      `VEXORA hat ${locked} von ${textChannels.length} Textkanälen vorübergehend für @everyone gesperrt.`,
      "Die ursprünglichen Kanalberechtigungen wurden gesichert. Eigene Staff-Ausnahmen bleiben bestehen.",
      "Nur der tatsächliche Serverbesitzer kann die Sperre über die Schaltfläche aufheben.",
    ].join("\n");
    await owner.send({ content: message.slice(0, 1900), components: lockdownButtons(guild.id), allowedMentions: { parse: [] } })
      .then(() => { ownerNotified = true; })
      .catch(error => console.error("VEXORA: Besitzer-DM zur Raid-Sperre fehlgeschlagen:", error.message));
  }

  return { locked, total: textChannels.length, ownerNotified, alreadyActive: false };
}

export function attachActivityGuard(client) {
  client.on("messageCreate", async message => {
    if (!message.inGuild() || message.author.bot || !message.content?.trim()) return;

    try {
      const env = await getGuildEnv(message.guildId);
      if (env.VEXORA_SPAM_ENABLED !== "true") return;

      const now = Date.now();
      const userKey = `${message.guildId}:${message.author.id}`;
      const userRecent = (userMessageWindows.get(userKey) || []).filter(time => now - time < 5_000);
      userRecent.push(now);
      userMessageWindows.set(userKey, userRecent);

      const guildRecent = (guildMessageWindows.get(message.guildId) || []).filter(entry => now - entry.at < 5_000);
      guildRecent.push({ at: now, userId: message.author.id });
      guildMessageWindows.set(message.guildId, guildRecent);

      const uniqueAuthors = new Set(guildRecent.map(entry => entry.userId)).size;
      const singleUserFlood = userRecent.length >= 12;
      const serverFlood = guildRecent.length >= 40 && uniqueAuthors >= 5;
      if (!singleUserFlood && !serverFlood) return;

      const cooldownKey = `spam:${message.guildId}`;
      if (now - (alertCooldowns.get(cooldownKey) || 0) < 60_000) return;
      alertCooldowns.set(cooldownKey, now);

      const detail = singleUserFlood
        ? `Ein Konto hat ${userRecent.length} Nachrichten in 5 Sekunden gesendet (Mitglied-ID: ${message.author.id}).`
        : `${guildRecent.length} Nachrichten von ${uniqueAuthors} Konten in 5 Sekunden erkannt.`;
      await alert(message.guild, env, "VEXORA – Spam erkannt", `${detail}\nEs wurde keine automatische Strafe und keine serverweite Sperre ausgelöst. Das Team kann den Kontext prüfen.`);
    } catch (error) {
      console.error("VEXORA: Spam-Schutz fehlgeschlagen:", error.message);
    }
  });

  client.on("guildMemberAdd", async member => {
    try {
      const env = await getGuildEnv(member.guild.id);
      if (env.VEXORA_RAID_ENABLED !== "true") return;

      const now = Date.now();
      const recent = (joinWindows.get(member.guild.id) || []).filter(entry => now - entry.at < 15_000);
      recent.push({
        at: now,
        userId: member.id,
        createdAt: Number(member.user?.createdTimestamp) || now,
      });
      joinWindows.set(member.guild.id, recent);

      const uniqueMembers = new Set(recent.map(entry => entry.userId)).size;
      const newAccounts = recent.filter(entry => now - entry.createdAt < 7 * 24 * 60 * 60 * 1000).length;
      if (recent.length < 8 || uniqueMembers < 6 || newAccounts < 4) return;

      const cooldownKey = `raid:${member.guild.id}`;
      if (now - (alertCooldowns.get(cooldownKey) || 0) < 60_000) return;
      alertCooldowns.set(cooldownKey, now);

      const settings = await getGuildSettings(member.guild.id);
      if (settings.serverLockdown?.active) return;

      const detail = `${recent.length} Beitritte von ${uniqueMembers} verschiedenen Konten innerhalb von 15 Sekunden; davon ${newAccounts} Konten jünger als 7 Tage.`;
      const result = await lockServerTextChannels(member.guild, settings, "Join-Raid", detail);
      await alert(
        member.guild,
        env,
        "VEXORA – Raid-Notfallsperre",
        `${detail}\nSchreibsperre: ${result.locked ?? 0} von ${result.total ?? 0} Textkanälen. Besitzer-DM: ${result.ownerNotified ? "gesendet" : "nicht zugestellt"}.\nDie Sperre ist rückgängig machbar; prüfe die Ursache vor der Freigabe.`,
        result.locked > 0 ? lockdownButtons(member.guild.id) : [],
      );
    } catch (error) {
      console.error("VEXORA: Raid-Schutz fehlgeschlagen:", error.message);
    }
  });

  client.on(Events.GuildAuditLogEntryCreate, async (entry, guild) => {
    try {
      const env = await getGuildEnv(guild.id);
      if (env.VEXORA_NUKE_ENABLED !== "true") return;
      if (![AuditLogEvent.ChannelDelete, AuditLogEvent.RoleDelete].includes(entry.action)) return;

      const executorId = entry.executorId || entry.executor?.id;
      if (!executorId || executorId === guild.ownerId || executorId === client.user?.id) return;
      const settings = await getGuildSettings(guild.id);
      const trusted = new Set(String(settings.trustedUserIds || "").split(",").map(value => value.trim()));
      if (trusted.has(executorId) || settings.serverLockdown?.active) return;

      const now = Date.now();
      const key = `${guild.id}:${executorId}`;
      const recent = (destructiveAuditWindows.get(key) || []).filter(item => now - item.at < 15_000);
      recent.push({ at: now, action: entry.action, targetId: entry.targetId || null });
      destructiveAuditWindows.set(key, recent);
      if (destructiveAuditWindows.size > 2000) {
        for (const [mapKey, items] of destructiveAuditWindows) {
          if (!items.length || now - items[items.length - 1].at > 60_000) destructiveAuditWindows.delete(mapKey);
        }
      }
      if (recent.length < 3) return;

      const cooldownKey = `nuke:${guild.id}`;
      if (now - (alertCooldowns.get(cooldownKey) || 0) < 60_000) return;
      alertCooldowns.set(cooldownKey, now);

      const detail = `${recent.length} Kanal-/Rollenlöschungen durch dasselbe Konto innerhalb von 15 Sekunden. Ausführende ID: ${executorId}.`;
      const result = await lockServerTextChannels(guild, settings, "Nuke-Schutz", detail);
      await alert(
        guild,
        env,
        "VEXORA – Nuke-Schutz ausgelöst",
        `${detail}\nVerbleibende Textkanäle mit Schreibsperre: ${result.locked ?? 0} von ${result.total ?? 0}. Die Sperre ist rückgängig machbar. Bereits gelöschte Discord-Objekte werden dadurch nicht wiederhergestellt.`,
        result.locked > 0 ? lockdownButtons(guild.id) : [],
      );
    } catch (error) {
      console.error("VEXORA: Nuke-Schutz fehlgeschlagen:", error.message);
    }
  });
}
