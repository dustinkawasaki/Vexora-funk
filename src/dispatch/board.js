import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder,
  MessageFlags, StringSelectMenuBuilder
} from "discord.js";
import { getGuildEnv, getGuildSettings, saveGuildSettings } from "../config/guildConfig.js";
import { isDispatcher, isOwner } from "../security/permissions.js";
import { callDutyRpc } from "../economy/duty.js";

const RADIO_STATES = ["Einsatzbereit", "Im Einsatz", "Nicht verfügbar", "Pause", "Rückmeldung erbeten"];
const JOB_LABELS = { police: "Polizei", dispatcher: "Leitstelle", police_dispatch: "Polizeileitstelle", fire_dispatch: "Feuerwehrleitstelle", ems_dispatch: "Rettungsdienstleitstelle", ems_emergency_paramedic: "Notarzt", fire_incident_command: "Feuerwehr-Einsatzleitung", fire: "Feuerwehr", ems: "Rettungsdienst", trucker: "LKW-Fahrer" };
const ephemeral = (i, content, extra = {}) => i.reply({ content, flags: MessageFlags.Ephemeral, ...extra });

async function canManage(interaction) {
  const member = interaction.member?.roles?.cache ? interaction.member : await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
  const env = await getGuildEnv(interaction.guildId);
  return member && (isOwner(member, env) || isDispatcher(member, env));
}

function boardEmbed(entries) {
  const embed = new EmbedBuilder().setColor(0x2878ff).setTitle("📻 Leitstellen-Info · Dienstübersicht")
    .setDescription(entries.length ? "Aktuelle Dienstübersicht. Über **Verwalten** kannst du den Dienststatus und Funkstatus einer Person bearbeiten." : "Aktuell ist niemand im Dienst.")
    .setTimestamp();
  for (const entry of entries.slice(0, 25)) {
    const status = entry.paused ? "⏸️ Dienst pausiert" : "🟢 Im Dienst";
    embed.addFields({ name: entry.name, value: [
      "**Bereich:** " + (JOB_LABELS[entry.job] || entry.job || "Unbekannt"),
      "**Dienstnummer:** " + (entry.serviceNumber || "Nicht hinterlegt"),
      "**Funkstatus:** " + (entry.radioStatus || "Einsatzbereit"),
      "**Dienst:** " + status
    ].join("\n"), inline: true });
  }
  return embed;
}

async function refreshBoard(guild, settings = null) {
  settings ||= await getGuildSettings(guild.id);
  if (!settings.dispatchInfoChannelId || !settings.dispatchInfoMessageId) return;
  const channel = await guild.channels.fetch(settings.dispatchInfoChannelId).catch(() => null);
  if (!channel?.isTextBased()) return;
  const message = await channel.messages.fetch(settings.dispatchInfoMessageId).catch(() => null);
  if (!message) return;
  const membersState = settings.dispatchBoardMembers || {};
  const entries = [];
  for (const [userId, state] of Object.entries(membersState)) {
    const member = await guild.members.fetch(userId).catch(() => null);
    if (!member) continue;
    entries.push({ userId, name: member.user.globalName || member.user.username, job: state.job, serviceNumber: state.serviceNumber, radioStatus: state.radioStatus, paused: state.paused === true });
  }
  const rows = [];
  const active = entries.slice(0, 25);
  for (let i = 0; i < active.length; i += 5) {
    rows.push(new ActionRowBuilder().addComponents(active.slice(i, i + 5).map(entry =>
      new ButtonBuilder().setCustomId("vexdispatch:manage:" + entry.userId).setLabel("Verwalten · " + entry.name.slice(0, 55)).setStyle(ButtonStyle.Primary)
    )));
  }
  await message.edit({ embeds: [boardEmbed(entries)], components: rows, allowedMentions: { parse: [] } }).catch(() => null);
}

async function getProfile(guildId, userId) {
  return callDutyRpc("vexora_get_job_profile", { p_guild_id: guildId, p_user_id: userId });
}

export async function handleDispatchInteraction(interaction) {
  if (!interaction.guildId || !interaction.guild) return false;

  if (interaction.isChatInputCommand() && interaction.commandName === "leitstelle-info") {
    if (!await canManage(interaction)) return ephemeral(interaction, "Nur die Leitstelle oder der Server-Owner darf die Leitstellen-Info einrichten.");
    const channel = interaction.options.getChannel("kanal", true);
    if (!channel?.isTextBased() || channel.type === ChannelType.GuildVoice) return ephemeral(interaction, "Bitte wähle einen Textkanal.");
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const settings = await getGuildSettings(interaction.guildId);
    let message = settings.dispatchInfoMessageId && settings.dispatchInfoChannelId === channel.id
      ? await channel.messages.fetch(settings.dispatchInfoMessageId).catch(() => null) : null;
    const initial = { embeds: [boardEmbed([])], components: [], allowedMentions: { parse: [] } };
    if (message) await message.edit(initial);
    else message = await channel.send(initial);
    await saveGuildSettings(interaction.guildId, { ...settings, dispatchInfoChannelId: channel.id, dispatchInfoMessageId: message.id, dispatchBoardMembers: settings.dispatchBoardMembers || {} }, interaction.user.id);
    await refreshBoard(interaction.guild, { ...settings, dispatchInfoChannelId: channel.id, dispatchInfoMessageId: message.id });
    await interaction.editReply("Leitstellen-Info wurde in " + channel.toString() + " eingerichtet. Die Übersicht wird künftig in derselben Nachricht aktualisiert.");
    return true;
  }

  if (interaction.isChatInputCommand() && interaction.commandName === "dienstantritt") {
    if (!await canManage(interaction)) return ephemeral(interaction, "Nur die konfigurierte Leitstelle oder der Server-Owner darf den Dienstantritt einleiten.");
    const targetUser = interaction.options.getUser("mitglied", true);
    const target = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
    if (!target) return ephemeral(interaction, "Das Mitglied wurde auf diesem Server nicht gefunden.");
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const env = await getGuildEnv(interaction.guildId);
    const dispatcherRoleIds = (env.VEXORA_DISPATCHER_ROLE_IDS || "").split(",").map(x => x.trim()).filter(Boolean);
    if (target.roles.cache.some(role => dispatcherRoleIds.includes(role.id))) {
      await callDutyRpc("vexora_sync_dispatcher_job", { p_guild_id: interaction.guildId, p_user_id: target.id });
    }
    const profile = await getProfile(interaction.guildId, target.id);
    if (!profile.has_job || !profile.is_active) return interaction.editReply("Diese Person hat keinen aktiven Beruf. Stelle sie zuerst mit /einstellen ein.");
    if (profile.on_duty) return interaction.editReply("Diese Person ist bereits im Dienst.");
    const result = await callDutyRpc("vexora_start_shift", { p_guild_id: interaction.guildId, p_user_id: target.id });
    const settings = await getGuildSettings(interaction.guildId);
    const members = { ...(settings.dispatchBoardMembers || {}) };
    members[target.id] = { job: profile.job === "dispatcher" ? (profile.career_path || profile.job) : profile.job, serviceNumber: profile.service_number || null, radioStatus: members[target.id]?.radioStatus || "Einsatzbereit", paused: false, startedAt: result.started_at || new Date().toISOString() };
    const next = { ...settings, dispatchBoardMembers: members };
    await saveGuildSettings(interaction.guildId, next, interaction.user.id);
    await refreshBoard(interaction.guild, next);
    await interaction.editReply("✅ Dienstantritt für " + target.toString() + " eingetragen. Bereich: **" + (JOB_LABELS[profile.job] || profile.job) + "** · Dienstnummer: **" + (profile.service_number || "noch nicht vergeben") + "**.");
    return true;
  }

  if (interaction.isButton() && interaction.customId.startsWith("vexdispatch:manage:")) {
    if (!await canManage(interaction)) return ephemeral(interaction, "Du darfst die Leitstellen-Dienste nicht verwalten.");
    const userId = interaction.customId.split(":")[2];
    const settings = await getGuildSettings(interaction.guildId);
    const state = settings.dispatchBoardMembers?.[userId];
    if (!state) return ephemeral(interaction, "Diese Person ist nicht mehr in der Dienstübersicht.");
    const member = await interaction.guild.members.fetch(userId).catch(() => null);
    if (!member) return ephemeral(interaction, "Das Mitglied wurde nicht gefunden.");
    const options = [
      { label: "Dienst pausieren", value: "pause", description: "Beendet die aktuelle Schicht und zahlt sie aus." },
      { label: "Dienst fortsetzen", value: "resume", description: "Setzt einen pausierten Dienst fort." },
      { label: "Dienst beenden", value: "end", description: "Beendet den Dienst und entfernt die Person aus der Übersicht." },
      { label: "Funkstatus ändern", value: "radio", description: "Ändert den angezeigten Funkstatus." }
    ];
    const menu = new StringSelectMenuBuilder().setCustomId("vexdispatch:action:" + userId).setPlaceholder("Aktion für " + (member.user.globalName || member.user.username)).addOptions(options);
    return ephemeral(interaction, "Verwaltung für " + member.toString() + " · aktueller Funkstatus: **" + (state.radioStatus || "Einsatzbereit") + "**", { components: [new ActionRowBuilder().addComponents(menu)] });
  }

  if (interaction.isStringSelectMenu() && interaction.customId.startsWith("vexdispatch:action:")) {
    if (!await canManage(interaction)) return ephemeral(interaction, "Du darfst die Leitstellen-Dienste nicht verwalten.");
    const userId = interaction.customId.split(":")[2], action = interaction.values[0];
    const settings = await getGuildSettings(interaction.guildId);
    const members = { ...(settings.dispatchBoardMembers || {}) };
    const state = members[userId];
    if (!state) return ephemeral(interaction, "Diese Person ist nicht mehr in der Dienstübersicht.");
    if (action === "radio") {
      const menu = new StringSelectMenuBuilder().setCustomId("vexdispatch:radio:" + userId).setPlaceholder("Neuen Funkstatus auswählen")
        .addOptions(RADIO_STATES.map(value => ({ label: value, value })));
      return interaction.update({ content: "Funkstatus für <@" + userId + "> auswählen:", components: [new ActionRowBuilder().addComponents(menu)] });
    }
    const profile = await getProfile(interaction.guildId, userId);
    if (action === "pause") {
      if (!profile.on_duty) return ephemeral(interaction, "Diese Person hat aktuell keine laufende Schicht.");
      await callDutyRpc("vexora_end_shift", { p_guild_id: interaction.guildId, p_user_id: userId });
      members[userId] = { ...state, paused: true, radioStatus: "Pause" };
    } else if (action === "resume") {
      if (!state.paused || profile.on_duty) return ephemeral(interaction, "Diese Person ist nicht pausiert.");
      await callDutyRpc("vexora_start_shift", { p_guild_id: interaction.guildId, p_user_id: userId });
      members[userId] = { ...state, paused: false, radioStatus: "Einsatzbereit" };
    } else if (action === "end") {
      if (profile.on_duty) await callDutyRpc("vexora_end_shift", { p_guild_id: interaction.guildId, p_user_id: userId });
      delete members[userId];
    }
    const next = { ...settings, dispatchBoardMembers: members };
    await saveGuildSettings(interaction.guildId, next, interaction.user.id);
    await refreshBoard(interaction.guild, next);
    return interaction.update({ content: action === "pause" ? "Dienst von <@" + userId + "> pausiert. Die bisherige Schicht wurde abgerechnet." : action === "resume" ? "Dienst von <@" + userId + "> fortgesetzt." : "Dienst von <@" + userId + "> beendet.", components: [] });
  }

  if (interaction.isStringSelectMenu() && interaction.customId.startsWith("vexdispatch:radio:")) {
    if (!await canManage(interaction)) return ephemeral(interaction, "Du darfst den Funkstatus nicht ändern.");
    const userId = interaction.customId.split(":")[2], radioStatus = interaction.values[0];
    const settings = await getGuildSettings(interaction.guildId);
    const members = { ...(settings.dispatchBoardMembers || {}) };
    if (!members[userId]) return ephemeral(interaction, "Diese Person ist nicht mehr in der Dienstübersicht.");
    members[userId] = { ...members[userId], radioStatus, paused: radioStatus === "Pause" ? members[userId].paused : false };
    const next = { ...settings, dispatchBoardMembers: members };
    await saveGuildSettings(interaction.guildId, next, interaction.user.id);
    await refreshBoard(interaction.guild, next);
    return interaction.update({ content: "Funkstatus für <@" + userId + "> wurde auf **" + radioStatus + "** geändert.", components: [] });
  }
  return false;
}
