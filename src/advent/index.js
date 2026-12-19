import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags } from "discord.js";
import { callDutyRpc } from "../economy/duty.js";

const EPHEMERAL = { flags: MessageFlags.Ephemeral };
const dateLabel = day => "Türchen " + day + " von 24";

function panel(status, reward = null) {
  const description = reward
    ? "🎁 **" + dateLabel(status.door) + " wurde geöffnet!**\n\nDeine zufällige Belohnung:\n**" + reward.reward_label + "**\n\n" + (status.door >= 24 ? "Der Adventskalender ist für dieses Jahr beendet. Frohe Weihnachten!" : "Das nächste Türchen kannst du morgen öffnen.")
    : "🎅 **" + dateLabel(status.door) + "**\n\nHinter jedem Türchen wartet eine zufällige VEXORA-Belohnung. Jede Person erhält ihre eigene Ziehung. Du kannst nur das heutige Türchen einmal öffnen.";
  const embed = new EmbedBuilder()
    .setColor(0x9b59b6)
    .setTitle("🎄 VEXORA · Adventskalender")
    .setDescription(description)
    .setFooter({ text: "VEXORA Adventskalender · " + status.year });
  const claimed = reward || status.claimed;
  const button = new ButtonBuilder()
    .setCustomId("vexadvent:open")
    .setLabel(claimed ? (status.door >= 24 ? "Adventskalender beendet" : "Nächstes Türchen morgen") : "🎁 Türchen öffnen")
    .setStyle(claimed ? ButtonStyle.Secondary : ButtonStyle.Success)
    .setDisabled(Boolean(claimed));
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(button)], allowedMentions: { parse: [] } };
}

async function getStatus(guildId, userId) {
  return callDutyRpc("vexora_advent_status", { p_guild_id: guildId, p_user_id: userId });
}

export async function handleAdventInteraction(interaction) {
  if (interaction.isChatInputCommand() && interaction.commandName === "adventskalender") {
    if (!interaction.guildId) {
      await interaction.reply({ content: "Der Adventskalender kann nur auf einem VEXORA-Discord-Server geöffnet werden.", ...EPHEMERAL });
      return true;
    }
    await interaction.deferReply(EPHEMERAL);
    const status = await getStatus(interaction.guildId, interaction.user.id);
    if (!status.event_open) {
      await interaction.editReply("🎄 Der VEXORA-Adventskalender ist vom 1. bis 24. Dezember geöffnet. Schau im Dezember wieder vorbei!");
      return true;
    }
    await interaction.editReply(panel(status, status.claimed ? status : null));
    return true;
  }

  if (interaction.isButton() && interaction.customId === "vexadvent:open") {
    if (!interaction.guildId) {
      await interaction.reply({ content: "Der Adventskalender funktioniert nur auf einem Server.", ...EPHEMERAL });
      return true;
    }
    await interaction.deferUpdate();
    try {
      const reward = await callDutyRpc("vexora_advent_open", {
        p_guild_id: interaction.guildId,
        p_user_id: interaction.user.id
      });
      const status = await getStatus(interaction.guildId, interaction.user.id);
      await interaction.editReply(panel(status, reward));
    } catch (error) {
      const status = await getStatus(interaction.guildId, interaction.user.id).catch(() => null);
      const message = String(error.message || "");
      if (status?.event_open) {
        await interaction.editReply(panel(status, status.claimed ? status : null));
      } else {
        await interaction.followUp({ content: message.includes("nur vom 1. bis 24.")
          ? "Dieses Türchen ist nicht mehr verfügbar. Der Adventskalender ist vom 1. bis 24. Dezember geöffnet."
          : "Das Türchen konnte gerade nicht geöffnet werden. Bitte starte /adventskalender erneut. " + message.slice(0, 180), ...EPHEMERAL });
      }
    }
    return true;
  }
  return false;
}
