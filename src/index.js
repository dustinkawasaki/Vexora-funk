import "dotenv/config";
import {
  Client, Events, GatewayIntentBits, MessageFlags, PermissionsBitField, EmbedBuilder,
  ActionRowBuilder, ButtonBuilder, ButtonStyle
} from "discord.js";
import { hasStaffRole, isOwner, isModerator, isDispatcher, canManageTarget } from "./security/permissions.js";
import { registerCommands } from "./commands/register.js";
import { attachMessageScanner } from "./moderation/messageScanner.js";
import { handleModerationButton } from "./moderation/actions.js";
import { attachLogging } from "./events/logging.js";
import { getGuildEnv, getGuildSettings, saveGuildSettings } from "./config/guildConfig.js";
import { attachActivityGuard } from "./moderation/activityGuard.js";
import { attachGlobalWarningAlerts, createGlobalWarning, isGlobalBotModerator } from "./moderation/globalWarnings.js";
import { callDutyRpc, getJobDefinition, formatDuration } from "./economy/duty.js";
import { handleSupportInteraction } from "./support.js";
import { handleDispatchInteraction } from "./dispatch/board.js";
import { handlePartnershipInteraction } from "./partnerships/index.js";
import { handleAdventInteraction } from "./advent/index.js";
import { attachPlayerMessageXp } from "./economy/playerProgress.js";

const required = ["DISCORD_TOKEN", "DISCORD_CLIENT_ID"];
const missing = required.filter(key => !process.env[key]);
if (missing.length) {
  console.error(`VEXORA: Fehlende Umgebungsvariablen: ${missing.join(", ")}`);
  process.exit(1);
}

const client = new Client({ intents: [
  GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers,
  GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent
] });

let commandsReady = false;
let clientReadyForGuildAlerts = false;
const setupCommandState = new Map();
const aiDmCooldown = new Map();
const developerIds = () => (process.env.VEXORA_DEVELOPER_IDS || "").split(",").map(id => id.trim()).filter(id => /^\d{17,20}$/.test(id));

async function saveUpdateDmPreference(userId, enabled) {
  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) throw new Error("Die Benachrichtigungsdatenbank ist nicht eingerichtet.");
  const url = new URL("/rest/v1/vexora_user_preferences", base);
  url.searchParams.set("on_conflict", "user_id");
  const response = await fetch(url, {
    method: "POST",
    headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ user_id: userId, update_dm_enabled: enabled, update_dm_enabled_at: enabled ? new Date().toISOString() : null, updated_at: new Date().toISOString() })
  });
  if (!response.ok) throw new Error("Speichern der Update-DM-Einstellung fehlgeschlagen (HTTP " + response.status + ").");
}

async function updateBotPresence() {
  const count = client.guilds.cache.size;
  client.user?.setActivity(`auf ${count} Discord-Servern`);
}

async function notifyDevelopersAboutGuild(guild) {
  const ids = developerIds();
  if (!ids.length) return;
  const owner = await guild.fetchOwner().catch(() => null);
  const details = [
    "🆕 **VEXORA Bot wurde zu einem neuen Server hinzugefügt**",
    `**Server:** ${guild.name}`,
    `**Server-ID:** ${guild.id}`,
    `**Besitzer:** ${owner ? `${owner.user.tag} (${owner.id})` : guild.ownerId}`,
    `**Mitglieder:** ${guild.memberCount ?? "Unbekannt"}`,
    `**Beigetreten:** <t:${Math.floor(Date.now() / 1000)}:F>`,
    `**VEXORA ist jetzt auf ${client.guilds.cache.size} Servern.**`,
    "",
    "-# VEXORA Bot"
  ].join("\n");
  for (const id of ids) {
    const user = await client.users.fetch(id).catch(() => null);
    await user?.send({ content: details, allowedMentions: { parse: [] } }).catch(error => {
      console.error("VEXORA: Developer-Servermeldung konnte nicht zugestellt werden:", error.message);
    });
  }
}

async function sendGuildWelcome(guild) {
  try {
    const existingSettings = await getGuildSettings(guild.id);
    await saveGuildSettings(guild.id, existingSettings, null);
  } catch (error) {
    console.error("VEXORA: Server-Grundeinstellungen konnten beim Beitritt nicht gespeichert werden:", error.message);
  }
  const guide = [
    "🤖 **Willkommen bei VEXORA Bot!**",
    "Hier ist dein Schnellstart für den Server.",
    "",
    "**Jederzeit:** `/help` – alle wichtigen Befehle und Erklärungen.",
    "",
    "**KI und Nachrichten:**",
    "• Nutze /ai für die KI. Im KI-Menü kannst du freiwillig Update-DMs aktivieren oder ablehnen. Deine Auswahl wird gespeichert.",
    "• Serverinhaber und internes VEXORA-Team erhalten wichtige Release-Informationen automatisch. Normale Mitglieder erhalten Release-DMs nur nach eigener Zustimmung.",
    "• Für `ankuendigung` zusätzlich den Zielkanal auswählen; nur der Serverbesitzer darf die eigene Server-Ankündigung erstellen.",
    "• `global` ist ausschließlich für den VEXORA-Bot-Inhaber freigegeben.",    "",
    "**Leitstelle:** Nutze `/setup leitstelle`, falls die Einrichtung für diesen Server freigeschaltet ist.",
    "Weitere Funktionen und Rechte findest du über `/help`.",
    "",
    "-# VEXORA Bot – automatische Begrüßung"
  ].join("\n");
  const owner = await guild.fetchOwner().catch(() => null);
  if (owner) {
    await owner.send({ content: guide, allowedMentions: { parse: [] } }).catch(error => {
      console.error("VEXORA: Willkommens-DM an Server-Owner fehlgeschlagen:", error.message);
    });
  }
  const botMember = guild.members.me || await guild.members.fetchMe().catch(() => null);
  if (!botMember) return;
  const candidates = [
    guild.systemChannel,
    ...guild.channels.cache.filter(channel => channel.isTextBased() && typeof channel.send === "function" && !channel.isThread()).values()
  ].filter(Boolean);
  const target = candidates.find(channel => {
    const permissions = channel.permissionsFor(botMember);
    return permissions?.has([PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages]);
  });
  if (target) {
    await target.send({
      content: "👋 **VEXORA Bot ist jetzt auf diesem Server!**\n\nStarte mit `/help` für die Befehlsübersicht. Möchtest du freiwillige Direktnachrichten zu VEXORA-Updates erhalten? Du kannst deine Auswahl jederzeit ändern.\n\n-# VEXORA Bot – automatische Begrüßung",
      components: [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("vexnotify:yes").setLabel("Update-DMs aktivieren").setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId("vexnotify:no").setLabel("Nein, danke").setStyle(ButtonStyle.Secondary)
      )],
      allowedMentions: { parse: [] }
    }).catch(error => {
      console.error("VEXORA: Begrüßungsnachricht im Serverkanal fehlgeschlagen:", error.message);
    });
  } else {
    console.log("VEXORA: Kein beschreibbarer Begrüßungskanal gefunden für", guild.id);
  }
}

const MUSIC_STUDIO_URL = "https://dustinkawasaki.github.io/Vexora-funk/music-studio.html";
function isSongRequest(text) {
  return /(?:^|\b)(?:erstelle|mach|mache|baue)\s+(?:mir\s+)?(?:einen?\s+)?song|song\s+(?:erstellen|machen|produzieren)|musikstudio/i.test(text);
}
async function sendSongMenu(target, ephemeral = false) {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setLabel("Eigene Stimme aufnehmen").setStyle(ButtonStyle.Link).setURL(MUSIC_STUDIO_URL + "#record"),
    new ButtonBuilder().setLabel("Auto-Tune öffnen").setStyle(ButtonStyle.Link).setURL(MUSIC_STUDIO_URL + "#autotune")
  );
  const payload = {
    content: "🎵 **VEXORA Musikstudio**\nNimm deine Stimme auf oder komponiere einen eigenen Instrumental-Beat direkt auf deinem Gerät. Du kannst die WAV-Datei speichern und mit deinem Discord-Konto per Knopfdruck an deinen eigenen DM senden. Die Komposition nutzt lokale Synthesizer-Regeln – keine kostenpflichtige Cloud-KI und kein Stimmenklonen.",
    components: [row],
    allowedMentions: { parse: [] }
  };
  if (ephemeral) return target.reply({ ...payload, flags: MessageFlags.Ephemeral });
  return target.send(payload);
}

async function answerDirectMessage(message) {
  if (message.author.bot || message.guild || message.channel.type !== 1) return;
  const question = String(message.content || "").trim();
  if (!question) return;
  if (isSongRequest(question)) { await sendSongMenu(message.channel); return; }
  const last = aiDmCooldown.get(message.author.id) || 0;
  if (Date.now() - last < 2500) return;
  aiDmCooldown.set(message.author.id, Date.now());
  if (!process.env.VEXORA_AI_BRIDGE_URL || !process.env.VEXORA_AI_BRIDGE_SECRET) {
    await message.reply("Die VEXORA-KI in Direktnachrichten ist noch nicht vollständig eingerichtet.").catch(() => null);
    return;
  }
  await message.channel.sendTyping().catch(() => null);
  try {
    const response = await fetch(new URL("/api/ai/dm", process.env.VEXORA_AI_BRIDGE_URL), {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Vexora-Bridge-Secret": process.env.VEXORA_AI_BRIDGE_SECRET },
      body: JSON.stringify({ userId: message.author.id, question: question.slice(0, 1500) })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.answer) throw new Error(data.error || `KI-Dienst HTTP ${response.status}`);
    const footer = `\n\n-# VEXORA Bot • Auf ${client.guilds.cache.size} Discord-Servern`;
    await message.reply({ content: (String(data.answer).slice(0, 1800) + footer), allowedMentions: { parse: [] } });
  } catch (error) {
    console.error("VEXORA: DM-KI fehlgeschlagen:", error.message);
    await message.reply("Die KI konnte gerade nicht antworten. Bitte versuche es später erneut.").catch(() => null);
  }
}
client.once(Events.ClientReady, async ready => {
  console.log(`VEXORA Bot online: ${ready.user.tag}`);
  clientReadyForGuildAlerts = true;
  await updateBotPresence();
  try {
    const guildIds = [...ready.guilds.cache.keys()];
    if (!guildIds.length && process.env.DISCORD_GUILD_ID) guildIds.push(process.env.DISCORD_GUILD_ID);
    await registerCommands({ token: process.env.DISCORD_TOKEN, clientId: process.env.DISCORD_CLIENT_ID, guildIds });
    commandsReady = true;
    for (const guildId of ready.guilds.cache.keys()) setupCommandState.set(guildId, (await getGuildSettings(guildId)).setupCommandEnabled === true);
    setInterval(async () => {
      for (const guildId of ready.guilds.cache.keys()) {
        try {
          const enabled = (await getGuildSettings(guildId)).setupCommandEnabled === true;
          if (setupCommandState.get(guildId) !== enabled) {
            await registerCommands({ token: process.env.DISCORD_TOKEN, clientId: process.env.DISCORD_CLIENT_ID, guildIds: [guildId] });
            setupCommandState.set(guildId, enabled);
          }
        } catch (error) { console.error(`VEXORA: Befehlsstatus für ${guildId} konnte nicht aktualisiert werden:`, error.message); }
      }
    }, 30_000);
  } catch (error) {
    console.error("VEXORA: Slash-Commands konnten nicht registriert werden:", error);
  }
});
client.on(Events.GuildCreate, async guild => {
  await updateBotPresence();
  await sendGuildWelcome(guild);
  if (clientReadyForGuildAlerts) await notifyDevelopersAboutGuild(guild);
  if (!commandsReady) return;
  try {
    await registerCommands({ token: process.env.DISCORD_TOKEN, clientId: process.env.DISCORD_CLIENT_ID, guildIds: [guild.id] });
  } catch (error) {
    console.error(`VEXORA: Slash-Commands für Server ${guild.id} konnten nicht registriert werden:`, error);
  }
});

client.on(Events.GuildDelete, updateBotPresence);
client.on(Events.MessageCreate, message => { void answerDirectMessage(message); });
attachPlayerMessageXp(client);

attachMessageScanner(client);
attachLogging(client);
attachActivityGuard(client);
attachGlobalWarningAlerts(client);

const factionEnv = { police: "POLICE_ROLE_ID", ems: "EMS_ROLE_ID", fire: "FIRE_ROLE_ID", trucker: "TRUCKER_ROLE_ID" };
const factionNames = { police: "Polizei", dispatcher: "Leitstelle", police_dispatcher: "Polizeileitstelle", fire_dispatcher: "Feuerwehrleitstelle", ems_dispatcher: "Rettungsdienstleitstelle", ems: "Rettungsdienst", fire: "Feuerwehr", trucker: "LKW-Fahrer" };
async function getEmploymentRole(guild, job, create = false) {
  const dispatcherRoles = {
    dispatcher: ["dispatcherJobRoleId", "Leitstelle"],
    police_dispatcher: ["policeDispatcherJobRoleId", "Polizeileitstelle"],
    fire_dispatcher: ["fireDispatcherJobRoleId", "Feuerwehrleitstelle"],
    ems_dispatcher: ["emsDispatcherJobRoleId", "Rettungsdienstleitstelle"]
  };
  if (dispatcherRoles[job]) {
    const settings = await getGuildSettings(guild.id);
    const [key, roleName] = dispatcherRoles[job];
    let role = settings[key] ? await guild.roles.fetch(settings[key]).catch(() => null) : null;
    if (!role && create) {
      const botMember = guild.members.me || await guild.members.fetchMe();
      if (!botMember.permissions.has(PermissionsBitField.Flags.ManageRoles)) throw new Error("Dem Bot fehlt die Berechtigung Rollen verwalten.");
      role = await guild.roles.create({ name: roleName, reason: "VEXORA: Berufsrolle Leitstelle automatisch anlegen" });
      await saveGuildSettings(guild.id, { ...settings, [key]: role.id }, null);
    }
    return role;
  }
  const env = await getGuildEnv(guild.id);
  const roleId = env[factionEnv[job]];
  return roleId ? await guild.roles.fetch(roleId).catch(() => null) : null;
}
const logAction = async (guild, title, description) => {
  const env = await getGuildEnv(guild.id);
  if (env.VEXORA_LOGS_ENABLED !== "true") return;
  const channel = env.LOG_CHANNEL_ID ? await guild.channels.fetch(env.LOG_CHANNEL_ID).catch(() => null) : null;
  if (channel?.isTextBased()) await channel.send({ embeds: [new EmbedBuilder().setColor(0x2878ff).setTitle(title).setDescription(description).setTimestamp()], allowedMentions: { parse: [] } }).catch(() => null);
};
const reply = (i, content) => i.reply({ content, flags: MessageFlags.Ephemeral });

client.on(Events.InteractionCreate, async interaction => {
  try {
    // Route support slash commands, modals and ticket buttons before other handlers.
    if (await handleSupportInteraction(interaction, client)) return;
    if (await handleDispatchInteraction(interaction)) return;
    if (await handlePartnershipInteraction(interaction)) return;
    if (await handleAdventInteraction(interaction)) return;
    if (interaction.isButton() && interaction.customId.startsWith("vexnotify:")) {
      const enabled = interaction.customId === "vexnotify:yes";
      if (!["vexnotify:yes", "vexnotify:no"].includes(interaction.customId)) return;
      await interaction.deferUpdate();
      try {
        await saveUpdateDmPreference(interaction.user.id, enabled);
        await interaction.editReply({ content: enabled ? "✅ Du erhältst ab jetzt freiwillige VEXORA-Update-DMs. Du kannst sie jederzeit über die Update-Einstellungen wieder abbestellen." : "Alles klar! Du erhältst keine freiwilligen VEXORA-Update-DMs. Wichtige persönliche Nachrichten zu deinen Aktionen, zum Beispiel ein Berufsangebot, bleiben davon unberührt.", components: [] });
      } catch (error) {
        await interaction.followUp({ content: error.message, flags: MessageFlags.Ephemeral }).catch(() => null);
      }
      return;
    }
    if (interaction.isButton() && interaction.customId.startsWith("vexhire:")) {
      const [, action, guildId, userId, job, expiresAt, dispatcherId] = interaction.customId.split(":");
      if (interaction.user.id !== userId) {
        await interaction.reply({ content: "Dieses Berufsangebot gehört einer anderen Person.", flags: MessageFlags.Ephemeral });
        return;
      }
      if (!["police", "dispatcher", "fire", "ems", "trucker", "police_dispatcher", "fire_dispatcher", "ems_dispatcher"].includes(job) || !Number.isFinite(Number(expiresAt))) {
        await interaction.reply({ content: "Dieses Berufsangebot ist ungültig.", flags: MessageFlags.Ephemeral });
        return;
      }
      if (Date.now() > Number(expiresAt)) {
        await interaction.update({ content: "Dieses Berufsangebot ist abgelaufen. Bitte wende dich an die Leitstelle.", components: [] });
        return;
      }
      if (action === "reject") {
        await interaction.update({ content: "Du hast das Berufsangebot abgelehnt. Es wurde keine Fraktionsrolle vergeben.", components: [] });
        const dispatcher = await client.users.fetch(dispatcherId).catch(() => null);
        await dispatcher?.send(`${interaction.user.tag} hat das Angebot für **${factionNames[job]}** abgelehnt.`).catch(() => null);
        return;
      }
      if (action === "accept") {
        await interaction.deferUpdate();
        const guild = await client.guilds.fetch(guildId).catch(() => null);
        const member = await guild?.members.fetch(userId).catch(() => null);
        if (!guild || !member) {
          await interaction.editReply({ content: "Du bist auf diesem Server nicht mehr auffindbar. Bitte wende dich an die Leitstelle.", components: [] });
          return;
        }
        const role = await getEmploymentRole(guild, job, false);
        const botMember = guild.members.me || await guild.members.fetchMe();
        if (!role || role.managed || !botMember.permissions.has(PermissionsBitField.Flags.ManageRoles) || botMember.roles.highest.comparePositionTo(role) <= 0) {
          await interaction.editReply({ content: "Die Fraktionsrolle ist momentan nicht korrekt eingerichtet. Die Leitstelle wurde nicht verändert.", components: [] });
          return;
        }
        try {
          const current = await callDutyRpc("vexora_get_job_profile", { p_guild_id: guildId, p_user_id: userId });
          if (current.has_job && current.is_active) {
            await interaction.editReply({ content: "Du hast inzwischen bereits einen aktiven Beruf. Dieses Angebot kann nicht mehr angenommen werden.", components: [] });
            return;
          }
          const hadRole = member.roles.cache.has(role.id);
          if (!hadRole) await member.roles.add(role, `Berufsangebot angenommen: ${factionNames[job]}`);
          try {
            if (job === "dispatcher") {
              await callDutyRpc("vexora_sync_dispatcher_job", { p_guild_id: guildId, p_user_id: userId });
            } else if (["police_dispatcher", "fire_dispatcher", "ems_dispatcher"].includes(job)) {
              await callDutyRpc("vexora_sync_dispatcher_job", { p_guild_id: guildId, p_user_id: userId });
              const careerPath = job.replace("_dispatcher", "_dispatch");
              await callDutyRpc("vexora_change_career", {
                p_guild_id: guildId, p_user_id: userId, p_career_path: careerPath, p_allow_locked: true
              });
            } else {
              await callDutyRpc("vexora_choose_job", {
                p_guild_id: guildId, p_user_id: userId, p_job: job,
                p_hourly_rate: getJobDefinition(job).hourlyRate
              });
            }
          } catch (error) {
            if (!hadRole) await member.roles.remove(role, "VEXORA: Berufsangebot wegen Datenbankfehler zurückgerollt.").catch(() => null);
            throw error;
          }
        } catch (error) {
          await interaction.editReply({ content: `Die Einstellung konnte nicht abgeschlossen werden: ${String(error.message).slice(0,180)}. Bitte wende dich an die Leitstelle.`, components: [] });
          return;
        }
        await interaction.editReply({ content: `Du hast das Berufsangebot angenommen! Du bist jetzt **${factionNames[job]}**. Deine Fraktionsrolle wurde vergeben.`, components: [] });
        await logAction(guild, "Berufsangebot angenommen", `Mitglied: <@${userId}>\\nBeruf: ${factionNames[job]}\\nAngebot durch: <@${dispatcherId}>`);
        const dispatcher = await client.users.fetch(dispatcherId).catch(() => null);
        await dispatcher?.send(`${interaction.user.tag} hat das Berufsangebot **${factionNames[job]}** angenommen.`).catch(() => null);
        return;
      }
    }
    if (interaction.isButton() && interaction.customId.startsWith("vexquit:")) {
      const [, action, guildId, userId] = interaction.customId.split(":");
      if (interaction.user.id !== userId || interaction.guildId !== guildId) {
        await interaction.reply({ content: "Diese Kündigungsaktion gehört einer anderen Person oder einem anderen Server.", flags: MessageFlags.Ephemeral });
        return;
      }
      if (action === "cancel") {
        await interaction.update({ content: "Kündigung abgebrochen. Dein Beruf bleibt bestehen.", components: [] });
        return;
      }
      if (action === "confirm") {
        await interaction.deferUpdate();
        const guild = interaction.guild;
        const member = await guild?.members.fetch(userId).catch(() => null);
        if (!member) {
          await interaction.editReply({ content: "Du bist auf diesem Server nicht mehr auffindbar.", components: [] });
          return;
        }
        const profile = await callDutyRpc("vexora_get_job_profile", { p_guild_id: guildId, p_user_id: userId });
        if (!profile.has_job || !profile.is_active) {
          await interaction.editReply({ content: "Du hast aktuell keinen aktiven Beruf.", components: [] });
          return;
        }
        if (profile.on_duty) {
          await interaction.editReply({ content: "Du bist noch im Dienst. Bitte lass deinen Dienst zuerst durch die Leitstelle beenden und bestätige danach deine Kündigung erneut.", components: [] });
          return;
        }
        const role = await getEmploymentRole(guild, profile.job, false);
        await callDutyRpc("vexora_deactivate_job", { p_guild_id: guildId, p_user_id: userId });
        if (role && member.roles.cache.has(role.id)) {
          await member.roles.remove(role, "VEXORA: Spieler hat selbst gekündigt.");
        }
        await interaction.editReply({ content: `Deine Kündigung wurde bestätigt. Dein Beruf **${factionNames[profile.job] || profile.job}** ist beendet. Dein bisheriges Guthaben bleibt erhalten.`, components: [] });
        await logAction(guild, "Eigenkündigung", `Mitglied: <@${userId}>\\nBeruf: ${factionNames[profile.job] || profile.job}\\nKontostand bleibt erhalten.`);
        return;
      }
    }
    if (interaction.isButton() && await handleModerationButton(interaction)) return;
    if (!interaction.isChatInputCommand()) return;
    const name = interaction.commandName;
    if (name === "help") return reply(interaction, "🤖 **VEXORA Bot – Hilfe & Schnellstart**\n\n**KI und Ankündigungen**\n• `/ai` – nur ein KI-Slash-Befehl. Im Feld `aktion` gibst du `chat`, `global`, `ankuendigung`, `ankuendigungskanal`, `dm-anmelden` oder `dm-abmelden` ein.\n• Bei `ankuendigung` zusätzlich den Zielkanal auswählen; nur der Serverbesitzer darf eine Ankündigung im eigenen Server vorbereiten.\n• `global` ist ausschließlich für den VEXORA-Bot-Inhaber.\n\n**Leitstelle und Roleplay**\n• `/setup leitstelle` – Leitstellen-Rolle einrichten (falls freigeschaltet)\n• `/job`, `/dienstantritt` – Beruf und Dienstverwaltung über die Leitstelle\n• `/leitstelle-info kanal` – Dienstübersicht mit Verwalten-Buttons einrichten\n• `/karriere` – XP-gesperrte Spezialisierungen wie Notarzt und Einsatzleitung\n• `/balance`, `/bank`, `/überweisen` – Eurokonto und Bank\n• `/einstellen`, `/feuern`, `/befördern`, `/degradieren` – Personalverwaltung mit passenden Rechten\n• `/partnerschaft neu` und `/partnerschaft anzeigen` – Partnerschaften mit Zustimmung verwalten\n\n**Moderation und Support**\n• `/kick`, `/ban`, `/warn`, `/clear` – Moderation mit erforderlichen Rechten\n• `/vexora support` – private Supportanfrage\n\nNicht jeder Befehl ist auf jedem Server freigeschaltet. Nutze `/help` jederzeit erneut für diese Übersicht.");
    if (name === "song") return sendSongMenu(interaction, true);
    if (name === "setup") {
      if (!interaction.guildId) return reply(interaction, "Die Einrichtung funktioniert nur auf einem Discord-Server.");
      if (interaction.user.id !== interaction.guild.ownerId && !interaction.memberPermissions?.has(PermissionsBitField.Flags.Administrator)) return reply(interaction, "Nur der Server-Owner oder Administratoren dürfen die Leitstellen-Rolle einrichten.");
      const role = interaction.options.getRole("rolle", true);
      if (role.managed || role.id === interaction.guild.id) return reply(interaction, "Diese Rolle kann nicht als Leitstellen-Rolle verwendet werden.");
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const settings = await getGuildSettings(interaction.guildId);
      await saveGuildSettings(interaction.guildId, { ...settings, dispatcherRole: role.id, setupCommandEnabled: false }, interaction.user.id);
      await registerCommands({ token: process.env.DISCORD_TOKEN, clientId: process.env.DISCORD_CLIENT_ID, guildIds: [interaction.guildId] });
      setupCommandState.set(interaction.guildId, false);
      return interaction.editReply({ content: `Leitstellen-Rolle gespeichert: <@&${role.id}>. Der Einrichtungsbefehl wurde wieder ausgeblendet. Du kannst ihn jederzeit im VEXORA-Dashboard erneut aktivieren.` });
    }
    if (name === "karriere") {
      if (!interaction.guildId) return reply(interaction, "Karriere-Spezialisierungen funktionieren nur auf einem Discord-Server.");
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const baseArgs = { p_guild_id: interaction.guildId, p_user_id: interaction.user.id };
      const profile = await callDutyRpc("vexora_get_job_profile", baseArgs);
      if (!profile.has_job || !profile.is_active) return interaction.editReply("Du brauchst zuerst einen aktiven Beruf.");
      const specialization = interaction.options.getString("spezialisierung", true);
      const specializationMeta = {
        ems_emergency_paramedic: { job: "ems", required: 200, label: "Notarzt" },
        fire_incident_command: { job: "fire", required: 300, label: "Einsatzleitung (Feuerwehr)" },
        police_dispatch: { job: "dispatcher", required: 300, label: "Polizeileitstelle" },
        fire_dispatch: { job: "dispatcher", required: 250, label: "Feuerwehrleitstelle" },
        ems_dispatch: { job: "dispatcher", required: 300, label: "Rettungsdienstleitstelle" }
      };
      const meta = specializationMeta[specialization];
      if (!meta) return interaction.editReply("Unbekannte Spezialisierung.");
      const required = meta.required;
      const label = meta.label;
      if (profile.job !== meta.job) {
        return interaction.editReply("Diese Spezialisierung gehört nicht zu deinem aktuellen Beruf.");
      }
      try {
        const result = await callDutyRpc("vexora_change_career", {
          ...baseArgs, p_career_path: specialization, p_allow_locked: false
        });
        return interaction.editReply("✅ Deine Laufbahn wurde auf **" + label + "** umgestellt. Neuer Rang: **" + result.rank_name + "** · XP in dieser Laufbahn: " + result.career_xp + ".");
      } catch (error) {
        if (String(error.message).includes("noch nicht freigeschaltet")) {
          return interaction.editReply("Diese Spezialisierung ist noch gesperrt. Du brauchst mindestens **" + required + " XP** in deinem Beruf. Dein aktueller Stand: **" + (profile.career_xp || 0) + " XP**.");
        }
        throw error;
      }
    }

    if (name === "kuendigen") {
      if (!interaction.guildId) return reply(interaction, "Diesen Befehl kannst du nur auf einem Discord-Server verwenden.");
      const profile = await callDutyRpc("vexora_get_job_profile", { p_guild_id: interaction.guildId, p_user_id: interaction.user.id });
      if (!profile.has_job || !profile.is_active) return reply(interaction, "Du hast aktuell keinen aktiven Beruf, den du kündigen könntest.");
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`vexquit:confirm:${interaction.guildId}:${interaction.user.id}`).setLabel("Ja, kündigen").setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId(`vexquit:cancel:${interaction.guildId}:${interaction.user.id}`).setLabel("Abbrechen").setStyle(ButtonStyle.Secondary),
      );
      return interaction.reply({
        content: `Möchtest du deinen Beruf **${factionNames[profile.job] || profile.job}** wirklich kündigen? Dein bisheriges Guthaben bleibt erhalten. Wenn du noch im Dienst bist, muss die Leitstelle deinen Dienst zuerst beenden.`,
        components: [row], flags: MessageFlags.Ephemeral
      });
    }

    if (name === "abwesend") {
      if (!interaction.guildId) return reply(interaction, "Diesen Befehl kannst du nur auf einem Discord-Server verwenden.");
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const sub = interaction.options.getSubcommand(true);
      const settings = await getGuildSettings(interaction.guildId);
      const absences = { ...(settings.absences || {}) };
      if (sub === "melden") {
        const reason = String(interaction.options.getString("grund") || "Keine Angabe").trim().slice(0, 120);
        const untilInput = String(interaction.options.getString("bis") || "").trim();
        let until = null;
        if (untilInput) {
          const timestamp = Date.parse(untilInput);
          if (!Number.isFinite(timestamp) || timestamp <= Date.now() || timestamp > Date.now() + 366 * 24 * 60 * 60 * 1000) {
            return interaction.editReply({ content: "Bitte gib eine gültige zukünftige Rückkehrzeit im ISO-Format an, höchstens ein Jahr im Voraus." });
          }
          until = new Date(timestamp).toISOString();
        }
        absences[interaction.user.id] = { reason, until, createdAt: new Date().toISOString() };
        await saveGuildSettings(interaction.guildId, { ...settings, absences }, interaction.user.id);
        return interaction.editReply({ content: "✅ Deine Abwesenheit wurde eingetragen." + (until ? "\nVoraussichtliche Rückkehr: <t:" + Math.floor(Date.parse(until) / 1000) + ":F>" : "") + "\nMit /abwesend zurueck meldest du dich wieder zurück." });
      }
      if (sub === "zurueck") {
        if (!absences[interaction.user.id]) return interaction.editReply({ content: "Für dich ist aktuell keine Abwesenheit eingetragen." });
        delete absences[interaction.user.id];
        await saveGuildSettings(interaction.guildId, { ...settings, absences }, interaction.user.id);
        return interaction.editReply({ content: "✅ Deine Abwesenheit wurde beendet. Willkommen zurück!" });
      }
      return interaction.editReply({ content: "Bitte nutze /abwesend melden oder /abwesend zurueck." });
    }

    if (["job", "balance"].includes(name)) {
      if (!interaction.guildId) return reply(interaction, "Das Wirtschaftssystem funktioniert nur innerhalb eines Discord-Servers.");
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const baseArgs = { p_guild_id: interaction.guildId, p_user_id: interaction.user.id };
      const finish = content => interaction.editReply({ content });

      if (name === "job" || name === "balance") {
        if (name === "job") {
          const dispatchMember = await interaction.guild?.members.fetch(interaction.user.id).catch(() => null);
          const dispatchEnv = await getGuildEnv(interaction.guildId);
          if (isDispatcher(dispatchMember, dispatchEnv)) { try { await callDutyRpc("vexora_sync_dispatcher_job", baseArgs); } catch (error) { if (String(error?.message || "").includes("Bitte beende zuerst")) return finish("Du bist noch in einem anderen Beruf eingestempelt. Bitte lass deinen aktuellen Dienst zuerst durch die Leitstelle beenden und versuche es danach erneut."); throw error; } }
        }
        const profile = await callDutyRpc("vexora_get_job_profile", baseArgs);
        if (!profile.has_job) {
          return finish(name === "job"
            ? "Du hast noch keinen Beruf. Die Leitstelle muss dich zuerst mit /einstellen einstellen."
            : "Du hast noch keinen Beruf und deshalb noch kein VEXORA-Konto.");
        }
        if (name === "balance") {
          return finish("Dein Kontostand auf diesem Server beträgt " + profile.balance + " €.");
        }
        const dutyText = profile.on_duty
          ? "Im Dienst seit " + (profile.started_at ? "<t:" + Math.floor(Date.parse(profile.started_at) / 1000) + ":R>" : "aktuell")
          : "Aktuell nicht im Dienst";
        const serviceText = profile.job === "dispatcher" ? "Keine Dienstnummer erforderlich" : "Dienstnummer: " + (profile.service_number || "Nicht hinterlegt");
        const xpText = "Beruflicher Rang: " + (profile.rank_name || "Anwärter") + " (Level " + (profile.career_level || 1) + ") · " + (profile.career_xp || 0) + " XP";
        const activeText = profile.is_active ? "Beruf aktiv" : "Beruf inaktiv – bitte an die Leitstelle wenden";
        return finish("Beruf: " + (getJobDefinition(profile.job)?.label || profile.job) + "\n" + serviceText + "\n" + xpText + "\nStundenlohn: " + profile.hourly_rate + " €\nKontostand: " + profile.balance + " €\n" + activeText + "\n" + dutyText);
      }
      if (name === "einstempeln") {
        const dispatchMember = await interaction.guild?.members.fetch(interaction.user.id).catch(() => null);
        const dispatchEnv = await getGuildEnv(interaction.guildId);
        if (isDispatcher(dispatchMember, dispatchEnv)) { try { await callDutyRpc("vexora_sync_dispatcher_job", baseArgs); } catch (error) { if (String(error?.message || "").includes("Bitte beende zuerst")) return finish("Du bist noch in einem anderen Beruf eingestempelt. Bitte nutze zuerst /ausstempeln und versuche es danach erneut."); throw error; } }
        const result = await callDutyRpc("vexora_start_shift", baseArgs);
        const serviceText = result.job === "dispatcher" ? "Keine Dienstnummer erforderlich." : "Dienstnummer bitte wie gewohnt verwenden.";
        return finish("Du bist jetzt als " + (getJobDefinition(result.job)?.label || result.job) + " eingestempelt. Stundenlohn: " + result.hourly_rate + " €. " + serviceText + "\nDienstbeginn: <t:" + Math.floor(Date.parse(result.started_at) / 1000) + ":F>");
      }
      const result = await callDutyRpc("vexora_end_shift", baseArgs);
      return finish("Dienst beendet: " + (getJobDefinition(result.job)?.label || result.job) + "\nDienstzeit: " + formatDuration(result.duration_minutes) + "\nVerdient: +" + result.earned + " €\nErhaltene XP: +" + (result.xp_added || 0) + " (insgesamt " + (result.career_xp || 0) + ")\nNeuer Rang: " + (result.rank_name || result.career_level || 1) + "\nNeuer Kontostand: " + result.balance + " €");
    }

    const member = await interaction.guild?.members.fetch(interaction.user.id).catch(() => null);
    const guildEnv = interaction.guildId ? await getGuildEnv(interaction.guildId) : process.env;

    if (name === "bot") {
      if (!interaction.guildId) return reply(interaction, "Dieser Befehl kann nur auf einem Discord-Server verwendet werden.");
      if (interaction.options.getSubcommand() === "warn") {
        if (!(await isGlobalBotModerator(interaction.user.id))) {
          return reply(interaction, "Zugriff verweigert. Nur freigegebene VEXORA-Developer und Bot-Moderatoren dürfen globale Verwarnungen erstellen.");
        }
        const userId = interaction.options.getString("discord_id", true).trim();
        const reason = interaction.options.getString("grund", true).trim();
        if (!/^\d{17,20}$/.test(userId)) return reply(interaction, "Bitte gib eine gültige Discord-ID mit 17 bis 20 Ziffern ein.");
        if (!reason || reason.length > 400) return reply(interaction, "Der Grund muss zwischen 1 und 400 Zeichen lang sein.");
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const warning = await createGlobalWarning({ userId, guildId: interaction.guildId, reason, issuedBy: interaction.user.id });
        if (!warning) throw new Error("Supabase hat keinen gespeicherten Verwarnungseintrag zurückgegeben.");
        return interaction.editReply({ content: `Globale Verwarnung gespeichert. Betroffene Discord-ID: ${userId}. Eintrag: ${warning.id}` });
      }
    }

    if (name === "vexora-status") {
      return reply(interaction, `VEXORA Bot ist online. Ping: ${client.ws.ping} ms. Rollenprüfung: ${hasStaffRole(member, guildEnv) ? "Team erkannt" : "kein Teamzugriff"}.`);
    }
    if (name === "vexora-hilfe") {
      return interaction.reply({ embeds: [new EmbedBuilder().setColor(0x2878ff).setTitle("VEXORA Bot – Hilfe").setDescription([
        "**Wirtschaft:** /job, /dienstantritt (Leitstelle), /balance, /kuendigen, /karriere",
        "**Moderation:** /warn, /kick, /ban, /clear",
        "**Globale Moderation:** /bot warn",
        "**Personal:** /promote, /demote, /einstellen (inkl. Polizei-, Feuerwehr- und Rettungsdienstleitstelle), /feuern",
        "**Fraktionen & Funk:** /fraktion, /funk, /leitstelle-info kanal",
        "**Saisonales:** /adventskalender – tägliche Zufallsbelohnung im Dezember",
        "**Partnerschaften:** /partnerschaft neu, /partnerschaft anzeigen",
        "**Status:** /vexora-status"
      ].join("\n"))], flags: MessageFlags.Ephemeral });
    }
    if (name === "fraktion") {
      const lines = Object.entries(factionEnv).map(([key, envKey]) => {
        const roleId = guildEnv[envKey];
        return `**${factionNames[key]}:** ${roleId ? `<@&${roleId}>` : "Noch nicht konfiguriert"}`;
      });
      return reply(interaction, lines.join("\n"));
    }
    if (name === "funk") {
      if (!isModerator(member, guildEnv) && !isDispatcher(member, guildEnv)) return reply(interaction, "Dafür brauchst du eine konfigurierte Leitstellen-, Owner- oder Moderator-Rolle.");
      const channel = guildEnv.FUNK_CHANNEL_ID ? await interaction.guild.channels.fetch(guildEnv.FUNK_CHANNEL_ID).catch(() => null) : null;
      if (!channel?.isTextBased()) return reply(interaction, "Der Funkkanal ist nicht eingerichtet. Bitte FUNK_CHANNEL_ID beim Hoster setzen.");
      await channel.send({ content: `📻 **VEXORA FUNK** · <@${interaction.user.id}>\n${interaction.options.getString("nachricht")}`, allowedMentions: { parse: [] } });
      return reply(interaction, "Funkmeldung wurde gesendet.");
    }

    const staffOnly = ["kick","ban","warn","clear","promote","demote"];
    if (staffOnly.includes(name) && !isModerator(member, guildEnv)) return reply(interaction, "Zugriff verweigert: Du brauchst eine konfigurierte Owner- oder Moderator-Rolle.");
    if (["einstellen","feuern"].includes(name) && !isDispatcher(member, guildEnv)) {
      return reply(interaction, "Nur die ausdrücklich konfigurierte Leitstelle darf Roleplay-Mitarbeiter einstellen oder entlassen.");
    }
    if (["promote", "demote"].includes(name)) {
      const requiredPermission = guildEnv.PROMOTE_PERMISSION === "administrator" ? PermissionsBitField.Flags.Administrator : PermissionsBitField.Flags.ManageRoles;
      if (!member?.permissions?.has(requiredPermission)) return reply(interaction, guildEnv.PROMOTE_PERMISSION === "administrator" ? "Nur Administratoren dürfen diese Aktion ausführen." : "Du brauchst die Discord-Berechtigung Rollen verwalten.");
    }

    if (["kick","ban","warn","promote","demote","einstellen","feuern"].includes(name)) {
      const user = interaction.options.getUser("mitglied", true);
      const target = await interaction.guild.members.fetch(user.id).catch(() => null);
      if (!target) return reply(interaction, "Mitglied wurde auf diesem Server nicht gefunden.");
      const botMember = interaction.guild.members.me;
      const employmentAction = ["einstellen","feuern"].includes(name);
      if (!employmentAction && !canManageTarget(member, target, botMember)) return reply(interaction, "Sicherheitsstopp: Dieses Mitglied steht auf gleicher/höherer Rollenebene oder kann nicht verwaltet werden.");
      if (employmentAction && (target.id === interaction.user.id || target.id === interaction.guild.ownerId || (member.id !== interaction.guild.ownerId && member.roles.highest.comparePositionTo(target.roles.highest) <= 0) || botMember.roles.highest.comparePositionTo(target.roles.highest) <= 0)) {
        return reply(interaction, "Sicherheitsstopp: Dieses Mitglied kann durch die Leitstelle nicht verwaltet werden.");
      }
      if (name === "ban" && !isOwner(member, guildEnv)) return reply(interaction, "Bannen ist nur Ownern erlaubt.");

      if (name === "kick" || name === "ban") {
        const permission = name === "kick" ? PermissionsBitField.Flags.KickMembers : PermissionsBitField.Flags.BanMembers;
        if (!botMember.permissions.has(permission)) return reply(interaction, `Dem Bot fehlt die Discord-Berechtigung: ${name === "kick" ? "Mitglieder kicken" : "Mitglieder bannen"}.`);
        const reason = interaction.options.getString("grund") || `VEXORA Moderation durch ${interaction.user.tag}`;
        if (name === "kick") await target.kick(reason);
        else await target.ban({ reason });
        await logAction(interaction.guild, name === "kick" ? "Mitglied gekickt" : "Mitglied gebannt", `Ziel: ${user.tag} (${user.id})\nTeam: <@${interaction.user.id}>\nGrund: ${reason}`);
        return reply(interaction, `${user.tag} wurde ${name === "kick" ? "gekickt" : "gebannt"}.`);
      }
      if (name === "warn") {
        const reason = interaction.options.getString("grund", true);
        await target.send(`Du hast eine Verwarnung auf **${interaction.guild.name}** erhalten. Grund: ${reason}`).catch(() => null);
        await logAction(interaction.guild, "Verwarnung", `Ziel: <@${user.id}>\nTeam: <@${interaction.user.id}>\nGrund: ${reason}`);
        return reply(interaction, `${user.tag} wurde verwarnt und der Vorgang protokolliert.`);
      }
      if (name === "promote" || name === "demote") {
        const role = interaction.options.getRole("rolle", true);
        if (role.managed || role.id === interaction.guild.id || botMember.roles.highest.comparePositionTo(role) <= 0) return reply(interaction, "Diese Rolle kann der Bot wegen Rollenrang oder Integration nicht verwalten.");
        if (member.id !== interaction.guild.ownerId && member.roles.highest.comparePositionTo(role) <= 0) return reply(interaction, "Du kannst keine Rolle auf gleicher oder höherer Ebene verwalten.");
        if (name === "promote") await target.roles.add(role, `Beförderung durch ${interaction.user.tag}`);
        else await target.roles.remove(role, `Degradierung durch ${interaction.user.tag}`);
        await logAction(interaction.guild, name === "promote" ? "Beförderung" : "Degradierung", `Mitglied: <@${user.id}>\nRolle: <@&${role.id}>\nDurch: <@${interaction.user.id}>`);
        return reply(interaction, `${role.name} wurde ${name === "promote" ? "vergeben" : "entfernt"}.`);
      }
      if (name === "einstellen" || name === "feuern") {
        const faction = interaction.options.getString("fraktion", true);
        const role = await getEmploymentRole(interaction.guild, faction, name === "einstellen");
        if (!role) return reply(interaction, `Die Rolle für ${factionNames[faction]} ist noch nicht konfiguriert.`);
        if (!role || role.managed || botMember.roles.highest.comparePositionTo(role) <= 0) return reply(interaction, "Die Fraktionsrolle fehlt oder liegt über der Bot-Rolle.");
        if (!botMember.permissions.has(PermissionsBitField.Flags.ManageRoles)) return reply(interaction, "Dem Bot fehlt die Berechtigung Rollen verwalten.");
        const hadRole = target.roles.cache.has(role.id);

        if (name === "einstellen") {
          try {
            const current = await callDutyRpc("vexora_get_job_profile", {
              p_guild_id: interaction.guildId, p_user_id: user.id
            });
            if (current.has_job && current.is_active) {
              return reply(interaction, `${user.tag} hat bereits einen aktiven Beruf.`);
            }
          } catch (error) {
            return reply(interaction, `Berufsstatus konnte nicht geprüft werden: ${String(error.message).slice(0,180)}`);
          }
          const definition = getJobDefinition(faction);
          const expiresAt = Date.now() + 24 * 60 * 60 * 1000;
          const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`vexhire:accept:${interaction.guildId}:${user.id}:${faction}:${expiresAt}:${interaction.user.id}`).setLabel("Annehmen").setStyle(ButtonStyle.Success),
            new ButtonBuilder().setCustomId(`vexhire:reject:${interaction.guildId}:${user.id}:${faction}:${expiresAt}:${interaction.user.id}`).setLabel("Ablehnen").setStyle(ButtonStyle.Danger),
          );
          try {
            await user.send({
              content: `**VEXORA – Neues Berufsangebot**\\nDir wurde auf **${interaction.guild.name}** ein Berufsangebot gemacht.\\n\\n**Beruf:** ${factionNames[faction]}\\n**Stundenlohn:** ${definition.hourlyRate} €\\n**Gültig:** 24 Stunden\\n\\nMöchtest du diesen Beruf annehmen?`,
              components: [row], allowedMentions: { parse: [] }
            });
          } catch {
            return reply(interaction, `Ich konnte ${user.tag} keine DM senden. Bitte die Person, Direktnachrichten vom Server zu erlauben. Es wurde noch kein Beruf vergeben.`);
          }
          await logAction(interaction.guild, "Berufsangebot versendet", `Mitglied: <@${user.id}>\\nBeruf: ${factionNames[faction]}\\nAngebot durch: <@${interaction.user.id}>`);
          return reply(interaction, `Berufsangebot für **${factionNames[faction]}** wurde an ${user.tag} per DM gesendet. Es wird erst nach Annahme eingestellt und ist 24 Stunden gültig.`);
        } else {
          try {
            const current = await callDutyRpc("vexora_get_job_profile", {
              p_guild_id: interaction.guildId, p_user_id: user.id
            });
            if (!current.has_job || current.job !== faction) {
              return reply(interaction, `Diese Person ist nicht bei ${factionNames[faction]} eingestellt.`);
            }
            await callDutyRpc("vexora_deactivate_job", { p_guild_id: interaction.guildId, p_user_id: user.id });
          } catch (error) {
            return reply(interaction, `Entlassung nicht möglich: ${String(error.message).slice(0,250)}`);
          }
          if (hadRole) await target.roles.remove(role, `Entlassung aus ${factionNames[faction]} durch ${interaction.user.tag}`);
        }

        await logAction(interaction.guild, name === "einstellen" ? "Fraktionseinstellung" : "Fraktionsentlassung", `Mitglied: <@${user.id}>\nFraktion: ${factionNames[faction]}\nDurch: <@${interaction.user.id}>`);
        return reply(interaction, `${user.tag} wurde ${name === "einstellen" ? "eingestellt" : "entlassen"}: ${factionNames[faction]}.`);
      }
    }

    if (name === "clear") {
      if (!interaction.channel?.isTextBased() || !interaction.channel.bulkDelete) return reply(interaction, "Dieser Kanal unterstützt das Löschen nicht.");
      const amount = interaction.options.getInteger("anzahl", true);
      if (!interaction.guild.members.me.permissionsIn(interaction.channel).has(PermissionsBitField.Flags.ManageMessages)) return reply(interaction, "Dem Bot fehlt Nachrichten verwalten.");
      const deleted = await interaction.channel.bulkDelete(amount, true);
      await logAction(interaction.guild, "Nachrichten gelöscht", `${deleted.size} Nachrichten · Kanal <#${interaction.channelId}> · durch <@${interaction.user.id}>`);
      return reply(interaction, `${deleted.size} Nachrichten gelöscht. Ältere Nachrichten als 14 Tage überspringt Discord.`);
    }
  } catch (error) {
    console.error("VEXORA: Interaktion fehlgeschlagen:", error);
    const knownErrors = [
      "Du bist bereits eingestempelt.",
      "Du bist aktuell nicht eingestempelt.",
      "Die Leitstelle muss dich zuerst einstellen.",
      "Dein Beruf ist derzeit nicht aktiv.",
      "Die Person ist noch im Dienst und muss zuerst durch die Leitstelle abgemeldet werden.",
      "Diese Person hat bereits einen anderen Beruf. Umschulung wird später ergänzt.",
      "Für diese Person ist kein Beruf hinterlegt."
    ];
    const message = knownErrors.find(text => String(error.message).includes(text))
      || (String(error.message).includes("SUPABASE_URL")
        ? "Die sichere Datenbankverbindung des Bots ist noch nicht eingerichtet."
        : "Die Aktion ist fehlgeschlagen. Prüfe Bot-Rechte, Rollenreihenfolge und Konfiguration.");
    if (interaction.isRepliable() && interaction.deferred) await interaction.editReply({ content: message }).catch(() => null);
    else if (interaction.isRepliable() && !interaction.replied) await reply(interaction, message).catch(() => null);
    else if (interaction.isRepliable()) await interaction.followUp({ content: message, flags: MessageFlags.Ephemeral }).catch(() => null);
  }
});

client.on(Events.Error, error => console.error("VEXORA Discord-Verbindungsfehler:", error));
try {
  await client.login(process.env.DISCORD_TOKEN);
} catch (error) {
  console.error("VEXORA konnte nicht gestartet werden:", error);
  process.exit(1);
}
