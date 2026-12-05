import { REST, Routes, SlashCommandBuilder } from "discord.js";
import { getGuildSettings } from "../config/guildConfig.js";

const factionChoices = [
  { name: "Polizei", value: "police" },
  { name: "Rettungsdienst", value: "ems" },
  { name: "Feuerwehr", value: "fire" },
  { name: "LKW-Fahrer", value: "trucker" },
];
const commands = [
  new SlashCommandBuilder().setName("vexora").setDescription("VEXORA-Funktionen.").addSubcommand(sub => sub.setName("support").setDescription("Erstellt eine private Supportanfrage mit Formular.")),
  new SlashCommandBuilder().setName("vexora-status").setDescription("Zeigt den Status von VEXORA Bot."),
  new SlashCommandBuilder().setName("job").setDescription("Zeigt deinen von der Leitstelle zugewiesenen Beruf und Dienststatus."),
  new SlashCommandBuilder().setName("einstempeln").setDescription("Beginnt deine Roleplay-Dienstzeit."),
  new SlashCommandBuilder().setName("ausstempeln").setDescription("Beendet deine Dienstzeit und zahlt deinen Lohn aus."),
  new SlashCommandBuilder().setName("balance").setDescription("Zeigt deinen VEXORA-Kontostand in Euro."),
  new SlashCommandBuilder().setName("kündigen").setDescription("Kündigt deinen aktuellen Beruf nach deiner Bestätigung."),
  new SlashCommandBuilder().setName("kick").setDescription("Entfernt ein Mitglied vom Server.")
    .addUserOption(o => o.setName("mitglied").setDescription("Mitglied").setRequired(true))
    .addStringOption(o => o.setName("grund").setDescription("Grund der Maßnahme").setMaxLength(400)),
  new SlashCommandBuilder().setName("ban").setDescription("Bannt ein Mitglied (nur Owner).")
    .addUserOption(o => o.setName("mitglied").setDescription("Mitglied").setRequired(true))
    .addStringOption(o => o.setName("grund").setDescription("Grund der Maßnahme").setMaxLength(400)),
  new SlashCommandBuilder().setName("warn").setDescription("Verwarnt ein Mitglied und protokolliert den Vorgang.")
    .addUserOption(o => o.setName("mitglied").setDescription("Mitglied").setRequired(true))
    .addStringOption(o => o.setName("grund").setDescription("Grund der Verwarnung").setRequired(true).setMaxLength(400)),
  new SlashCommandBuilder().setName("bot").setDescription("Globale VEXORA-Botverwaltung.")
    .addSubcommand(sub => sub.setName("warn").setDescription("Erstellt eine globale Verwarnung anhand der Discord-ID.")
      .addStringOption(o => o.setName("discord_id").setDescription("Discord-ID des betroffenen Kontos").setRequired(true).setMinLength(17).setMaxLength(20))
      .addStringOption(o => o.setName("grund").setDescription("Nachvollziehbarer Grund der Verwarnung").setRequired(true).setMaxLength(400))),
  new SlashCommandBuilder().setName("clear").setDescription("Löscht mehrere Nachrichten.")
    .addIntegerOption(o => o.setName("anzahl").setDescription("Anzahl (2–100)").setMinValue(2).setMaxValue(100).setRequired(true)),
  new SlashCommandBuilder().setName("promote").setDescription("Weist einem Mitglied eine höhere/ausgewählte Rangrolle zu.")
    .addUserOption(o => o.setName("mitglied").setDescription("Mitglied").setRequired(true))
    .addRoleOption(o => o.setName("rolle").setDescription("Rolle, die vergeben werden soll").setRequired(true)),
  new SlashCommandBuilder().setName("demote").setDescription("Entfernt eine Rangrolle von einem Mitglied.")
    .addUserOption(o => o.setName("mitglied").setDescription("Mitglied").setRequired(true))
    .addRoleOption(o => o.setName("rolle").setDescription("Rolle, die entfernt werden soll").setRequired(true)),
  new SlashCommandBuilder().setName("einstellen").setDescription("Stellt ein Mitglied in eine Fraktion ein.")
    .addUserOption(o => o.setName("mitglied").setDescription("Mitglied").setRequired(true))
    .addStringOption(o => o.setName("fraktion").setDescription("Fraktion").setRequired(true).addChoices(...factionChoices)),
  new SlashCommandBuilder().setName("feuern").setDescription("Entlässt ein Mitglied aus einer Fraktion.")
    .addUserOption(o => o.setName("mitglied").setDescription("Mitglied").setRequired(true))
    .addStringOption(o => o.setName("fraktion").setDescription("Fraktion").setRequired(true).addChoices(...factionChoices)),
  new SlashCommandBuilder().setName("fraktion").setDescription("Zeigt die eingerichteten VEXORA-Fraktionen."),
  new SlashCommandBuilder().setName("funk").setDescription("Sendet eine Nachricht in den konfigurierten Funkkanal.")
    .addStringOption(o => o.setName("nachricht").setDescription("Funkmeldung").setRequired(true).setMaxLength(1500)),
  new SlashCommandBuilder().setName("song").setDescription("Öffnet das VEXORA Musikstudio und den Song-Workflow."),
  new SlashCommandBuilder().setName("ai").setDescription("VEXORA-KI und globale Nachrichten.")
    .addSubcommand(sub => sub.setName("server-ankuendigung").setDescription("KI-Ankündigung auf deinem eigenen Server erstellen.")
      .addChannelOption(o => o.setName("kanal").setDescription("Zielkanal auf diesem Server auswählen").addChannelTypes(0).setRequired(true)))
    .addSubcommand(sub => sub.setName("chat").setDescription("Öffnet den privaten VEXORA-KI-Chat."))
    .addSubcommand(sub => sub.setName("global").setDescription("Öffnet das Formular für eine globale KI-Nachricht."))
    .addSubcommand(sub => sub.setName("ankuendigungskanal").setDescription("Legt den Ankündigungskanal dieses Servers fest.")
      .addChannelOption(o => o.setName("kanal").setDescription("Textkanal für globale VEXORA-Ankündigungen").addChannelTypes(0).setRequired(true)))
    .addSubcommand(sub => sub.setName("dm-anmelden").setDescription("Erlaubt globale VEXORA-Nachrichten per DM."))
    .addSubcommand(sub => sub.setName("dm-abmelden").setDescription("Deaktiviert globale VEXORA-Nachrichten per DM.")),
  new SlashCommandBuilder().setName("help").setDescription("Zeigt die VEXORA-Befehle und erklärt den Einstieg."),
  new SlashCommandBuilder().setName("vexora-hilfe").setDescription("Zeigt die verfügbaren VEXORA-Befehle."),
];

export async function registerCommands({ token, clientId, guildIds }) {
  const ids = [...new Set((guildIds || []).filter(Boolean))];
  if (!ids.length) throw new Error("Keine Discord-Server zum Registrieren der Slash-Befehle gefunden.");
  const rest = new REST({ version: "10" }).setToken(token);
  for (const guildId of ids) {
    const settings = await getGuildSettings(guildId);
    const body = commands.map(command => command.toJSON());
    if (settings.setupCommandEnabled === true) body.push(new SlashCommandBuilder().setName("setup").setDescription("Einmalige Server-Einrichtung für VEXORA.").addSubcommand(sub => sub.setName("leitstelle").setDescription("Wählt die Discord-Rolle der Leitstelle aus.").addRoleOption(option => option.setName("rolle").setDescription("Leitstellen-Rolle").setRequired(true))).toJSON());
    await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body });
  }
  console.log(`VEXORA: Slash-Commands in ${ids.length} Server(n) registriert.`);
}
