import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from "discord.js";
import { getGuildEnv, getGuildSettings } from "../config/guildConfig.js";
import { classifyInsult } from "./insultFilter.js";

const processedMessages = new Map();
const MAX_PROCESSED_MESSAGES = 5000;

function actionRow(channelId, messageId, userId, reportId) {
  const id = action => `vexmod:${action}:${channelId}:${messageId}:${userId}:${reportId}`;
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(id("warn")).setLabel("Verwarnen").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(id("ignore")).setLabel("Ignorieren").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(id("kick")).setLabel("Kick").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(id("ban")).setLabel("Bann").setStyle(ButtonStyle.Danger),
  );
}

export function attachMessageScanner(client) {
  client.on("messageCreate", async message => {
    if (!message.inGuild() || message.author.bot || !message.content?.trim()) return;
    if (processedMessages.has(message.id)) return;
    processedMessages.set(message.id, Date.now());
    if (processedMessages.size > MAX_PROCESSED_MESSAGES) {
      for (const id of [...processedMessages.keys()].slice(0, 1000)) processedMessages.delete(id);
    }

    try {
      const env = await getGuildEnv(message.guildId);
      if (env.VEXORA_FILTER_ENABLED !== "true") return;
      const reviewChannelId = env.FILTER_REVIEW_CHANNEL_ID || env.LOG_CHANNEL_ID;
      if (!reviewChannelId) return;

      const settings = await getGuildSettings(message.guildId);
      const verdict = classifyInsult(message.content, {
        level: settings.filterLevel || "medium",
        customTerms: settings.blockedTerms || "",
      });
      if (!verdict.unsafe) return;

      const logChannel = await message.guild.channels.fetch(reviewChannelId).catch(() => null);
      if (!logChannel?.isTextBased() || !logChannel.send) return;

      const safeContent = message.content.replace(/@/g, "@\u200b").slice(0, 1200);
      const report = await logChannel.send({
        content: [
          "**VEXORA – Lokaler Beleidigungsfilter: möglicher Treffer**",
          `Mitglied: <@${message.author.id}> (${message.author.id})`,
          `Kanal: <#${message.channelId}>`,
          `Zeit: <t:${Math.floor(message.createdTimestamp / 1000)}:F>`,
          `Erkannte Begriffe: ${verdict.matches.join(", ").slice(0, 300) || "benutzerdefinierte Regel"}`,
          `Nachricht: > ${safeContent.replace(/\n/g, "\n> ")}`,
          `Nachricht öffnen: ${message.url}`,
          "",
          "Dies ist ein regelbasierter Hinweis, kein KI-Urteil. Es wurde **keine automatische Strafe** ausgelöst. Bitte prüft den Kontext manuell.",
        ].join("\n"),
        allowedMentions: { parse: [] },
      });
      await report.edit({ components: [actionRow(message.channelId, message.id, message.author.id, report.id)] });
    } catch (error) {
      console.error("VEXORA: Lokaler Beleidigungsfilter fehlgeschlagen:", error.message);
    }
  });
}
