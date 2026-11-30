import { Events, EmbedBuilder } from "discord.js";
import { getGuildEnv, getGuildSettings } from "../config/guildConfig.js";

async function sendDmAlert(client, guild, eventKey, title, details) {
  try {
    const settings = await getGuildSettings(guild.id);
    if (settings.dmNotificationsEnabled !== true || !settings.notificationUserId) return;
    if (settings.notificationEvents?.[eventKey] === false) return;
    const recipient = await client.users.fetch(settings.notificationUserId).catch(() => null);
    if (!recipient) return;
    const message = [
      "🔔 **VEXORA-Sicherheitsmeldung**",
      `Server: **${guild.name}**`,
      `Ereignis: **${title}**`,
      details,
      `Zeit: <t:${Math.floor(Date.now() / 1000)}:F>`,
    ].filter(Boolean).join("\n").slice(0, 1900);
    await recipient.send({ content: message, allowedMentions: { parse: [] } }).catch(() => null);
  } catch (error) {
    console.error("VEXORA: DM-Sicherheitsmeldung fehlgeschlagen:", error.message);
  }
}

async function sendLog(guild, title, description, color = 0x2878ff) {
  const env = await getGuildEnv(guild.id);
  if (env.VEXORA_LOGS_ENABLED !== "true" || !env.LOG_CHANNEL_ID) return;
  const channel = await guild.channels.fetch(env.LOG_CHANNEL_ID).catch(() => null);
  if (!channel?.isTextBased()) return;
  const embed = new EmbedBuilder().setColor(color).setTitle(title).setDescription(description.slice(0, 4000)).setTimestamp();
  await channel.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => null);
}

export function attachLogging(client) {
  client.on(Events.GuildMemberAdd, async member => {
    const env = await getGuildEnv(member.guild.id);
    if (env.VEXORA_WELCOME_ENABLED === "true" && env.WELCOME_CHANNEL_ID) {
      const channel = await member.guild.channels.fetch(env.WELCOME_CHANNEL_ID).catch(() => null);
      if (channel?.isTextBased()) await channel.send({ content: `Willkommen auf **VEXORA** <@${member.id}>! Bitte lies die Serverregeln.`, allowedMentions: { users: [member.id] } }).catch(() => null);
    }
    await sendLog(member.guild, "Mitglied beigetreten", `<@${member.id}> · ${member.user.tag} · ID: ${member.id}`, 0x22c55e);
    await sendDmAlert(client, member.guild, "memberJoin", "Neues Mitglied beigetreten", `Mitglied: ${member.user.tag} · ID: ${member.id}`);
  });

  client.on(Events.GuildMemberRemove, async member => {
    const env = await getGuildEnv(member.guild.id);
    if (env.VEXORA_WELCOME_ENABLED === "true" && env.GOODBYE_CHANNEL_ID) {
      const channel = await member.guild.channels.fetch(env.GOODBYE_CHANNEL_ID).catch(() => null);
      if (channel?.isTextBased()) await channel.send({ content: `<@${member.id}> hat den Server verlassen.`, allowedMentions: { parse: [] } }).catch(() => null);
    }
    await sendLog(member.guild, "Mitglied hat verlassen", `${member.user?.tag ?? "Unbekannt"} · ID: ${member.id}`, 0xf59e0b);
    await sendDmAlert(client, member.guild, "memberLeave", "Mitglied hat den Server verlassen oder wurde entfernt", `Mitglied-ID: ${member.id}`);
  });

  client.on(Events.MessageDelete, async message => {
    if (!message.guild || message.author?.bot) return;
    await sendLog(message.guild, "Nachricht gelöscht", `Autor: ${message.author?.tag ?? "Unbekannt"}\nKanal: <#${message.channelId}>\nInhalt: ${(message.content || "[kein Text/Cache]").slice(0, 1500)}`, 0xef4444);
    await sendDmAlert(client, message.guild, "messageDelete", "Nachricht gelöscht", `Autor: ${message.author?.tag ?? "Unbekannt"} · Kanal: <#${message.channelId}> · Nachrichten-ID: ${message.id}`);
  });

  client.on(Events.MessageUpdate, async (before, after) => {
    if (!after.guild || after.author?.bot || before.content === after.content) return;
    await sendLog(after.guild, "Nachricht bearbeitet", `Autor: ${after.author?.tag ?? "Unbekannt"}\nKanal: <#${after.channelId}>\nVorher: ${(before.content || "[nicht im Cache]").slice(0, 700)}\nNachher: ${(after.content || "[leer]").slice(0, 700)}`, 0x64748b);
    await sendDmAlert(client, after.guild, "messageUpdate", "Nachricht bearbeitet", `Autor: ${after.author?.tag ?? "Unbekannt"} · Kanal: <#${after.channelId}> · Nachrichten-ID: ${after.id}`);
  });

  client.on(Events.GuildBanAdd, async ban => {
    await sendLog(ban.guild, "Mitglied gebannt", `${ban.user.tag} · ID: ${ban.user.id}\nGrund: ${ban.reason ?? "Nicht angegeben"}`, 0xdc2626);
    await sendDmAlert(client, ban.guild, "memberBan", "Mitglied gebannt", `${ban.user.tag} · ID: ${ban.user.id}`);
  });

  client.on(Events.GuildRoleCreate, async role => {
    await sendLog(role.guild, "Rolle erstellt", `Rolle: ${role.name} · ID: ${role.id}`);
    await sendDmAlert(client, role.guild, "roleCreate", "Rolle erstellt", `Rolle: ${role.name} · ID: ${role.id}`);
  });
  client.on(Events.GuildRoleUpdate, async (before, after) => {
    await sendLog(after.guild, "Rolle geändert", `Rolle: ${after.name} · ID: ${after.id}`);
    await sendDmAlert(client, after.guild, "roleUpdate", "Rolle oder Rollenrechte geändert", `Rolle: ${after.name} · ID: ${after.id}`);
  });
  client.on(Events.GuildRoleDelete, async role => {
    await sendLog(role.guild, "Rolle gelöscht", `Rolle: ${role.name} · ID: ${role.id}`, 0xef4444);
    await sendDmAlert(client, role.guild, "roleDelete", "Rolle gelöscht", `Rolle: ${role.name} · ID: ${role.id}`);
  });

  client.on(Events.ChannelCreate, async channel => {
    if (!channel.guild) return;
    await sendLog(channel.guild, "Kanal erstellt", `Kanal: ${channel.name} · ID: ${channel.id}`);
    await sendDmAlert(client, channel.guild, "channelCreate", "Kanal erstellt", `Kanal: #${channel.name} · ID: ${channel.id}`);
  });
  client.on(Events.ChannelUpdate, async (before, after) => {
    if (!after.guild) return;
    await sendLog(after.guild, "Kanal geändert", `Kanal: ${after.name} · ID: ${after.id}`);
    await sendDmAlert(client, after.guild, "channelUpdate", "Kanal oder Berechtigungen geändert", `Kanal: #${after.name} · ID: ${after.id}`);
  });
  client.on(Events.ChannelDelete, async channel => {
    if (!channel.guild) return;
    await sendLog(channel.guild, "Kanal gelöscht", `Kanal: ${channel.name} · ID: ${channel.id}`, 0xef4444);
    await sendDmAlert(client, channel.guild, "channelDelete", "Kanal gelöscht", `Kanal: #${channel.name} · ID: ${channel.id}`);
  });
}
