import { EmbedBuilder, PermissionsBitField } from "discord.js";
import { getGuildSettings, saveGuildSettings } from "../config/guildConfig.js";

const RELEASE_INTERVAL_MS = 60_000;
const running = new Set();

function trustedIds(settings) {
  return new Set(String(settings.trustedUserIds || "").split(",").map(value => value.trim()).filter(value => /^\d{17,20}$/.test(value)));
}

async function notify(guild, settings, member, ageDays, roleId, until) {
  const channelId = settings.quarantineChannel || settings.logChannel;
  if (!channelId) return;
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased() || !channel.send) return;
  const embed = new EmbedBuilder()
    .setColor(0xf59e0b)
    .setTitle("VEXORA – neues Konto in Quarantäne")
    .setDescription([
      `Mitglied: <@${member.id}>`,
      `Kontoalter: ${ageDays} Tage`,
      `Quarantäne-Rolle: <@&${roleId}>`,
      `Voraussichtliche Freigabe: <t:${Math.floor(until / 1000)}:F>`,
      "",
      "Automatische Einstufung anhand des Kontoalters. Bitte prüft den Einzelfall manuell."
    ].join("\n"))
    .setTimestamp();
  await channel.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => null);
}

async function releaseExpired(guild) {
  const settings = await getGuildSettings(guild.id);
  const records = settings.quarantineMembers && typeof settings.quarantineMembers === "object" ? settings.quarantineMembers : {};
  const now = Date.now();
  let changed = false;
  for (const [userId, record] of Object.entries(records)) {
    if (!record || Number(record.until) > now) continue;
    const member = await guild.members.fetch(userId).catch(() => null);
    if (member && record.roleId && member.roles.cache.has(record.roleId)) {
      await member.roles.remove(record.roleId, "VEXORA: Quarantänezeit abgelaufen").catch(error => {
        console.error("VEXORA: Quarantäne-Rolle konnte nicht entfernt werden:", error.message);
      });
    }
    delete records[userId];
    changed = true;
  }
  if (changed) await saveGuildSettings(guild.id, { ...settings, quarantineMembers: records }, guild.ownerId);
}

export function attachFakeAccountGuard(client) {
  client.on("guildMemberAdd", async member => {
    try {
      const settings = await getGuildSettings(member.guild.id);
      if (member.id === member.guild.ownerId || trustedIds(settings).has(member.id)) return;
      const roleId = String(settings.quarantineRole || "");
      if (!/^\d{17,20}$/.test(roleId)) return;
      const minimumDays = Math.min(30, Math.max(1, Number(settings.minimumAccountAgeDays) || 7));
      const ageDays = Math.floor((Date.now() - member.user.createdTimestamp) / 86_400_000);
      if (ageDays >= minimumDays) return;

      const role = await member.guild.roles.fetch(roleId).catch(() => null);
      const botMember = member.guild.members.me || await member.guild.members.fetchMe().catch(() => null);
      if (!role || role.managed || !botMember?.permissions.has(PermissionsBitField.Flags.ManageRoles) ||
          botMember.roles.highest.comparePositionTo(role) <= 0) {
        console.warn("VEXORA: Quarantäne nicht angewendet – Rolle oder Bot-Berechtigungen prüfen.", member.guild.id);
        return;
      }

      const days = Math.min(28, Math.max(1, Number(settings.quarantineDays) || 7));
      const until = Date.now() + days * 86_400_000;
      await member.roles.add(role, `VEXORA: Konto jünger als ${minimumDays} Tage`);
      const records = settings.quarantineMembers && typeof settings.quarantineMembers === "object" ? settings.quarantineMembers : {};
      records[member.id] = { roleId: role.id, until, createdAt: new Date().toISOString() };
      await saveGuildSettings(member.guild.id, { ...settings, quarantineMembers: records }, member.guild.ownerId);
      if (settings.quarantineDmEnabled !== false) {
        await member.send(`Dein Discord-Konto ist jünger als ${minimumDays} Tage. Du wurdest deshalb vorübergehend der Quarantäne-Rolle auf **${member.guild.name}** zugewiesen. Die vorgesehene Dauer beträgt ${days} Tage. Falls das ein Fehler ist, wende dich bitte an das Serverteam.`).catch(() => null);
      }
      await notify(member.guild, settings, member, ageDays, role.id, until);
    } catch (error) {
      console.error("VEXORA: Fake-Account-Prüfung fehlgeschlagen:", error.message);
    }
  });

  if (running.has(client)) return;
  running.add(client);
  const timer = setInterval(async () => {
    for (const guild of client.guilds.cache.values()) {
      try { await releaseExpired(guild); }
      catch (error) { console.error("VEXORA: Quarantäne-Freigabe fehlgeschlagen:", error.message); }
    }
  }, RELEASE_INTERVAL_MS);
  timer.unref?.();
}
