import { Events } from "discord.js";
import { randomInt } from "node:crypto";
import { callDutyRpc } from "./duty.js";

const RANKS = [
  { level: 50, name: "Legende" },
  { level: 35, name: "Elite-Spieler" },
  { level: 20, name: "Veteran" },
  { level: 10, name: "Stammspieler" },
  { level: 5, name: "Aktiver Spieler" },
  { level: 1, name: "Neuling" }
];

export function attachPlayerMessageXp(client) {
  client.on(Events.MessageCreate, async message => {
    if (!message.guildId || message.author.bot || message.webhookId) return;
    const content = String(message.content || "").trim();
    if (content.length < 8 || content.startsWith("/") || content.startsWith("!")) return;
    try {
      const result = await callDutyRpc("vexora_award_player_message_xp", {
        p_guild_id: message.guildId,
        p_user_id: message.author.id,
        p_amount: randomInt(5, 16)
      });
      if (!result?.awarded || !result.level_up) return;
      const previousLevel = Math.max(1, Number(result.previous_level) || Number(result.level) - 1);
      const rank = RANKS.find(item => Number(result.level) >= item.level)?.name || result.rank_name || "Neuling";
      await message.channel.send({
        content: "🎉 <@" + message.author.id + "> **Levelaufstieg!**\nDu bist von **Level " +
          previousLevel + "** auf **Level " + result.level + "** aufgestiegen!\nNeuer Spieler-Rang: **" +
          rank + "** · +" + result.amount + " XP",
        allowedMentions: { users: [message.author.id] }
      });
    } catch (error) {
      console.error("VEXORA: Spieler-XP konnten nicht vergeben werden:", error.message);
    }
  });
}
