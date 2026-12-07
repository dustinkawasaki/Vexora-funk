import { Events, PermissionsBitField } from "discord.js";
import { getGuildSettings, saveGuildSettings } from "../config/guildConfig.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const SNOWFLAKE = /^[0-9]{17,20}$/;
let expirySweepStarted = false;

function trustedUsers(settings) {
  return new Set(String(settings.trustedUserIds || "").split(",").map(value => value.trim()).filter(value => SNOWFLAKE.test(value)));
}

function accountAgeDays(user, now = Date.now()) {
  const created = Number(user?.createdTimestamp || 0);
  return created > 0 ? (now - created) / DAY_MS : Infinity;
}

async function notifyChannel(guild, settings, content) {
  const channelId = settings.quarantineChannel || settings.logChannel;
  if (!SNOWFLAKE.test(String(channelId || ""))) return;
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (channel?.isTextBased() && channel.send) {
    await channel.send({ content: content.slice(0, 1800), allowedMentions: { parse: [] } }).catch(() => null);
  }
}

async function processExpiredQuarantines(guild) {
  const settings = await getGuildSettings(guild.id);
  const cases = Array.isArray(settings.quarantineCases) ? settings.quarantineCases : [];
  if (!cases.length) return;
  const now = Date.now();
  const remaining = [];
  let changed = false;
  for (const entry of cases) {
    if (!entry || !SNOWFLAKE.test(String(entry.userId || "")) || !SNOWFLAKE.test(String(entry.roleId || ""))) {
      changed = true;
      continue;
    }
    if (Number(entry.expiresAt) > now) {
      remaining.push(entry);
      continue;
    }
    const member = await guild.members.fetch(entry.userId).catch(error => { if (Number(error?.code) === 10007 || Number(error?.status) === 404) return null; throw error; });
    if (!member) {
      changed = true;
      continue;
    }
    if (member.roles.cache.has(entry.roleId)) {
      try {
        await member.roles.remove(entry.roleId, "VEXORA: automatische Quarantänefrist abgelaufen");
      } catch (error) {
        console.error("VEXORA: Quarantäne-Rolle konnte nicht entfernt werden:", error.message);
        remaining.push(entry);
        continue;
      }
    }
    changed = true;
    await notifyChannel(guild, settings, `🔓 **Quarantäne beendet**\nMitglied-ID: ${entry.userId}\nDie festgelegte Quarantänefrist ist abgelaufen.`);
  }
  if (changed) {
    settings.quarantineCases = remaining.slice(-500);
    await saveGuildSettings(guild.id, settings, guild.ownerId);
  }
}

export function attachAccountQuarantine(client) {
  client.on(Events.GuildMemberAdd, async member => {
    try {
      const settings = await getGuildSettings(member.guild.id);
      if (settings.quarantineEnabled !== true) return;
      const trusted = trustedUsers(settings);
      if (trusted.has(member.id)) return;

      const minAgeDays = Math.min(30, Math.max(1, Number(settings.minimumAccountAgeDays) || 7));
      const age = accountAgeDays(member.user);
      if (age >= minAgeDays) return;

      const roleId = String(settings.quarantineRole || "");
      if (!SNOWFLAKE.test(roleId) || roleId === member.guild.id) {
        console.error("VEXORA: Quarantäne aktiviert, aber keine gültige Quarantäne-Rolle konfiguriert.");
        return;
      }
      const botMember = await member.guild.members.fetchMe();
      const role = await member.guild.roles.fetch(roleId).catch(() => null);
      if (!role || role.managed || !botMember.permissions.has(PermissionsBitField.Flags.ManageRoles) || botMember.roles.highest.comparePositionTo(role) <= 0) {
        console.error("VEXORA: Quarantäne-Rolle fehlt, ist verwaltet oder liegt über der Bot-Rolle.");
        await notifyChannel(member.guild, settings, "⚠️ **VEXORA Quarantäne konnte nicht angewendet werden**\nDie Quarantäne-Rolle ist nicht verfügbar oder VEXORA hat keine ausreichende Rollenberechtigung.");
        return;
      }

      const days = Math.min(30, Math.max(1, Number(settings.quarantineDays) || 7));
      await member.roles.add(role, `VEXORA: Konto jünger als ${minAgeDays} Tage; Quarantäne für ${days} Tage`);
      const expiresAt = Date.now() + days * DAY_MS;
      const existing = Array.isArray(settings.quarantineCases) ? settings.quarantineCases : [];
      settings.quarantineCases = [...existing.filter(entry => entry?.userId !== member.id), {
        userId: member.id,
        roleId,
        expiresAt,
        createdAt: new Date().toISOString(),
      }].slice(-500);
      try {
        await saveGuildSettings(member.guild.id, settings, member.guild.ownerId);
      } catch (error) {
        await member.roles.remove(role, "VEXORA: Quarantäne-Datensatz konnte nicht gespeichert werden").catch(() => null);
        throw error;
      }

      await notifyChannel(member.guild, settings, [
        "🔒 **VEXORA – neues Konto vorübergehend in Quarantäne**",
        `Mitglied-ID: ${member.id}`,
        `Kontoalter: ${Math.floor(age)} Tage (Grenzwert: ${minAgeDays} Tage)`,
        `Quarantänefrist: ${days} Tage`,
        `Freigabe vorgesehen: <t:${Math.floor(expiresAt / 1000)}:F>`,
        "Bitte prüft das Konto manuell. Der Filter stellt keine Feststellung über das Verhalten der Person dar.",
      ].join("\n"));

      if (settings.quarantineDmEnabled !== false) {
        await member.send(`Dein Konto ist auf **${member.guild.name}** vorübergehend in einer Sicherheits-Quarantäne, weil es jünger als ${minAgeDays} Tage ist. Die vorgesehene Dauer beträgt ${days} Tage. Das Serverteam kann den Fall prüfen.`).catch(() => null);
      }
    } catch (error) {
      console.error("VEXORA: Account-Quarantäne fehlgeschlagen:", error.message);
    }
  });

  if (!expirySweepStarted) {
    expirySweepStarted = true;
    client.once(Events.ClientReady, () => {
      const sweep = () => {
        for (const guild of client.guilds.cache.values()) {
          void processExpiredQuarantines(guild).catch(error => console.error("VEXORA: Quarantäne-Ablaufprüfung fehlgeschlagen:", error.message));
        }
      };
      sweep();
      const timer = setInterval(sweep, 15 * 60 * 1000);
      timer.unref?.();
    });
  }
}
