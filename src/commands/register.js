import { REST, Routes, SlashCommandBuilder } from "discord.js";
import { getGuildSettings } from "../config/guildConfig.js";
import { mergeCommandDefinitions } from "./merge.js";

const factionChoices = [
  { name: "Polizei", value: "police" },
  { name: "Leitstelle", value: "dispatcher" },
  { name: "Polizeileitstelle", value: "police_dispatcher" },
  { name: "Feuerwehrleitstelle", value: "fire_dispatcher" },
  { name: "Rettungsdienstleitstelle", value: "ems_dispatcher" },
  { name: "Rettungsdienst", value: "ems" },
  { name: "Feuerwehr", value: "fire" },
  { name: "LKW-Fahrer", value: "trucker" },
];
const commands = [
  new SlashCommandBuilder().setName("adventskalender").setDescription("Öffnet dein tägliches VEXORA-Adventskalender-Türchen."),
  new SlashCommandBuilder().setName("vexora").setDescription("VEXORA-Funktionen.").addSubcommand(sub => sub.setName("support").setDescription("Erstellt eine private Supportanfrage mit Formular.")),
  new SlashCommandBuilder().setName("vexora-status").setDescription("Zeigt den Status von VEXORA Bot."),
  new SlashCommandBuilder().setName("job").setDescription("Zeigt deine Personalakte.").addSubcommand(sub => sub.setName("me").setDescription("Zeigt deine eigene Personalakte.")),
  new SlashCommandBuilder().setName("abwesend").setDescription("Meldet dich als abwesend oder zurück.")
    .addSubcommand(sub => sub.setName("melden").setDescription("Trägt deine Abwesenheit ein.")
      .addStringOption(o => o.setName("grund").setDescription("Optionaler Grund").setMaxLength(120))
      .addStringOption(o => o.setName("bis").setDescription("Rückkehrzeit als ISO-Datum, z. B. 2026-12-15T18:00:00+01:00").setMaxLength(40)))
    .addSubcommand(sub => sub.setName("zurueck").setDescription("Meldet dich wieder zurück.")),
  new SlashCommandBuilder().setName("dienstantritt").setDescription("Leitet den Dienstantritt eines Mitarbeiters ein (Leitstelle).")
    .addUserOption(o => o.setName("mitglied").setDescription("Mitglied, das den Dienst antritt").setRequired(true)),
  new SlashCommandBuilder().setName("leitstelle-info").setDescription("Richtet die zentrale Leitstellen-Info ein.")
    .addSubcommand(sub => sub.setName("kanal").setDescription("Legt den Kanal für die Dienstübersicht fest.")
      .addChannelOption(o => o.setName("kanal").setDescription("Kanal für Leitstellen-Info").addChannelTypes(0).setRequired(true))),
  new SlashCommandBuilder().setName("partnerschaft").setDescription("Verwaltet VEXORA-Serverpartnerschaften.")
    .addSubcommand(sub => sub.setName("anzeigen").setDescription("Zeigt aktive Serverpartnerschaften."))
    .addSubcommand(sub => sub.setName("neu").setDescription("Startet eine neue Partnerschaftsanfrage.")
      .addStringOption(o => o.setName("servername").setDescription("Name des Partner-Servers").setRequired(true).setMaxLength(100))
      .addStringOption(o => o.setName("server_id").setDescription("Discord-Server-ID des Partner-Servers").setRequired(true).setMinLength(17).setMaxLength(20))
      .addStringOption(o => o.setName("kontakt_id").setDescription("Discord-ID des Ansprechpartners").setRequired(true).setMinLength(17).setMaxLength(20))
      .addStringOption(o => o.setName("einladung").setDescription("Optionaler Einladungslink zum Partner-Server").setMaxLength(200))),
  new SlashCommandBuilder().setName("balance").setDescription("Zeigt deinen VEXORA-Kontostand in Euro."),
  new SlashCommandBuilder().setName("kuendigen").setDescription("Kündigt deinen aktuellen Beruf nach deiner Bestätigung."),
  new SlashCommandBuilder().setName("karriere").setDescription("Wählt eine durch Erfahrung freigeschaltete Spezialisierung.")
    .addStringOption(o => o.setName("spezialisierung").setDescription("Freigeschaltete Laufbahn").setRequired(true).addChoices(
      { name: "Notarzt (Rettungsdienst · 200 XP)", value: "ems_emergency_paramedic" },
      { name: "Einsatzleitung (Feuerwehr · 300 XP)", value: "fire_incident_command" },
      { name: "Polizeileitstelle (300 XP)", value: "police_dispatch" },
      { name: "Feuerwehrleitstelle (250 XP)", value: "fire_dispatch" },
      { name: "Rettungsdienstleitstelle (300 XP)", value: "ems_dispatch" }
    )),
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
  new SlashCommandBuilder().setName("ai").setDescription("VEXORA-KI: Aktion als Text eingeben.")
    .addStringOption(o => o.setName("aktion").setDescription("Zum Beispiel chat, global, ankuendigung, dm-anmelden").setRequired(true).setMaxLength(40))
    .addChannelOption(o => o.setName("kanal").setDescription("Optionaler Zielkanal für die globale Nachricht").addChannelTypes(0, 5).setRequired(false)),
  new SlashCommandBuilder().setName("help").setDescription("Zeigt die VEXORA-Befehle und erklärt den Einstieg."),
  new SlashCommandBuilder().setName("vexora-hilfe").setDescription("Zeigt die verfügbaren VEXORA-Befehle."),
];

export async function registerCommands({ token, clientId, guildIds }) {
  const ids = [...new Set((guildIds || []).filter(Boolean))];
  if (!ids.length) throw new Error("Keine Discord-Server zum Registrieren der Slash-Befehle gefunden.");
  const rest = new REST({ version: "10" }).setToken(token);
  for (const guildId of ids) {
    const settings = await getGuildSettings(guildId);
    const additions = commands.map(command => command.toJSON());
    if (settings.setupCommandEnabled === true) additions.push(new SlashCommandBuilder().setName("setup").setDescription("Einmalige Server-Einrichtung für VEXORA.").addSubcommand(sub => sub.setName("leitstelle").setDescription("Wählt die Discord-Rolle der Leitstelle aus.").addRoleOption(option => option.setName("rolle").setDescription("Leitstellen-Rolle").setRequired(true))).toJSON());
    const route = Routes.applicationGuildCommands(clientId, guildId);
    const existing = await rest.get(route);
    const body = mergeCommandDefinitions(existing, additions, {
      removeNames: settings.setupCommandEnabled === true ? ["kündigen", "einstempeln", "ausstempeln"] : ["kündigen", "setup", "einstempeln", "ausstempeln"],
      preferAdditions: true,
    });
    await rest.put(route, { body });
  }
  console.log(`VEXORA: Slash-Commands in ${ids.length} Server(n) registriert.`);
}
