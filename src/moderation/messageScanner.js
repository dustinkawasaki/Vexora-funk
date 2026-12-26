import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from "discord.js";
import { getGuildEnv } from "../config/guildConfig.js";

const AI_ENDPOINT = process.env.VEXORA_AI_ENDPOINT
  || "https://vexora-discord.dustinleon11.workers.dev/api/moderation/classify";
const scanCooldowns = new Map();
const USER_SCAN_COOLDOWN_MS = 3_000;

function actionRow(channelId, messageId, userId, reportId) {
  const id = action => `vexmod:${action}:${channelId}:${messageId}:${userId}:${reportId}`;
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(id("warn")).setLabel("Verwarnen").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(id("ignore")).setLabel("Ignorieren").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(id("kick")).setLabel("Kick").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(id("ban")).setLabel("Bann").setStyle(ButtonStyle.Danger),
  );
}

async function classifyMessage(content, guildId, context = "") {
  const token = process.env.DISCORD_TOKEN;
  if (!token) throw new Error("DISCORD_TOKEN fehlt.");
  const response = await fetch(AI_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bot ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ content: content.slice(0, 1200), context: context.slice(0, 1800), guild_id: guildId }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`KI-Prüfung HTTP ${response.status}`);
  const result = await response.json();
  if (typeof result.unsafe !== "boolean") throw new Error("Ungültige KI-Antwort.");
  return result;
}

export function attachMessageScanner(client) {
  client.on("messageCreate", async message => {
    if (!message.inGuild() || message.author.bot || !message.content?.trim()) return;

    try {
      const env = await getGuildEnv(message.guildId);
      if (env.VEXORA_FILTER_ENABLED !== "true" || env.VEXORA_FILTER_CONSENT !== "true") return;
      const reviewChannelId = env.FILTER_REVIEW_CHANNEL_ID || env.LOG_CHANNEL_ID;
      if (!reviewChannelId) return;

      const now = Date.now();
      const cooldownKey = `${message.guildId}:${message.author.id}`;
      const lastScan = scanCooldowns.get(cooldownKey) || 0;
      if (now - lastScan < USER_SCAN_COOLDOWN_MS) return;
      scanCooldowns.set(cooldownKey, now);
      if (scanCooldowns.size > 5_000) {
        for (const [key, timestamp] of scanCooldowns) {
          if (now - timestamp > 10 * 60_000) scanCooldowns.delete(key);
        }
      }

      const recent = await message.channel.messages.fetch({ limit: 6, before: message.id }).catch(() => null);
      const context = recent ? [...recent.values()].reverse().map(item => `${item.author?.username || "Mitglied"}: ${String(item.content || "").slice(0, 250)}`).join("\n") : "";
      const verdict = await classifyMessage(message.content, message.guildId, context);
      if (!verdict.unsafe) return;

      const logChannel = await message.guild.channels.fetch(reviewChannelId).catch(() => null);
      if (!logChannel?.isTextBased() || !logChannel.send) return;

      const safeContent = message.content.replace(/@/g, "@\u200b").slice(0, 1200);
      const allowedCategories = new Set(["S1", "S2", "S3"]);
      const categories = Array.isArray(verdict.categories)
        ? verdict.categories.filter(category => allowedCategories.has(category)).join(", ")
        : "";
      const report = await logChannel.send({
        content: [
          "**VEXORA – KI-Prüfung: mögliche Beleidigung erkannt**",
          `Mitglied: <@${message.author.id}> (${message.author.id})`,
          `Kanal: <#${message.channelId}>`,
          `Zeit: <t:${Math.floor(message.createdTimestamp / 1000)}:F>`,
          `Kategorie: ${categories || "mögliche Beleidigung/Belästigung"}`,
          `Nachricht: > ${safeContent.replace(/\n/g, "\n> ")}`,
          `Nachricht öffnen: ${message.url}`,
          "",
          "Dies ist nur ein KI-Hinweis. Es wurde **keine automatische Strafe** ausgelöst. Bitte prüft den Kontext manuell.",
        ].join("\n"),
        allowedMentions: { parse: [] },
      });
      await report.edit({ components: [actionRow(message.channelId, message.id, message.author.id, report.id)] });
    } catch (error) {
      console.error("VEXORA: KI-Nachrichtenprüfung fehlgeschlagen:", error.message);
    }
  });
}
