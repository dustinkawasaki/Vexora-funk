import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags
} from "discord.js";
import { getGuildEnv } from "../config/guildConfig.js";
import { isModerator, isOwner } from "../security/permissions.js";

const BASE = () => process.env.SUPABASE_URL;
const KEY = () => process.env.SUPABASE_SERVICE_ROLE_KEY;
async function db(method, params = {}, body = null, prefer = "") {
  if (!BASE() || !KEY()) throw new Error("Supabase ist für Partnerschaften nicht eingerichtet.");
  const url = new URL("/rest/v1/vexora_partnerships", BASE());
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
  const response = await fetch(url, {
    method,
    headers: {
      apikey: KEY(), Authorization: "Bearer " + KEY(),
      "Content-Type": "application/json",
      ...(prefer ? { Prefer: prefer } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const raw = await response.text();
  let data = [];
  try { data = raw ? JSON.parse(raw) : []; } catch {}
  if (!response.ok) throw new Error(data?.message || "Partnerschaftsdatenbank meldet HTTP " + response.status);
  return data;
}
const ephemeral = (i, content, extra = {}) => i.reply({ content, flags: MessageFlags.Ephemeral, ...extra });
const getOne = async id => (await db("GET", { id: "eq." + id, select: "*" }))[0] || null;
const patch = async (id, values) => (await db("PATCH", { id: "eq." + id, select: "*" }, values, "return=representation"))[0] || null;
function validInvite(value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !["discord.gg", "discord.com"].includes(url.hostname)) return null;
    if (url.hostname === "discord.com" && !url.pathname.startsWith("/invite/")) return null;
    return url.toString();
  } catch { return null; }
}
async function canCreate(interaction) {
  const member = interaction.member?.roles?.cache ? interaction.member : await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
  const env = await getGuildEnv(interaction.guildId);
  const extraIds = (process.env.VEXORA_PARTNERSHIP_ROLE_IDS || "").split(",").map(x => x.trim()).filter(Boolean);
  return member && (isOwner(member, env) || isModerator(member, env) || member.roles.cache.some(role => extraIds.includes(role.id)));
}
async function notifyRequester(client, row, text, buttons = []) {
  const user = await client.users.fetch(row.requester_user_id).catch(() => null);
  if (user) await user.send({ content: text, components: buttons.length ? [new ActionRowBuilder().addComponents(...buttons)] : [], allowedMentions: { parse: [] } }).catch(() => null);
}
function channelButton(row) {
  return new ButtonBuilder().setCustomId("vexpartner:create_channel:" + row.id).setLabel("Partnerschaftskanal erstellen").setStyle(ButtonStyle.Success);
}
async function afterContactAcceptance(interaction, row) {
  const targetGuild = await interaction.client.guilds.fetch(row.target_server_id).catch(() => null);
  if (targetGuild) {
    const owner = await targetGuild.fetchOwner().catch(() => null);
    if (owner?.id === row.contact_user_id) {
      const updated = await patch(row.id, { status: "owner_approved", owner_approved_by: owner.id, owner_approved_at: new Date().toISOString(), owner_approval_method: "verified_guild_owner" });
      await notifyRequester(interaction.client, updated || row, "✅ Der Kontakt hat zugestimmt und ist als Serverinhaber des Partner-Servers bestätigt. Möchtest du auf deinem Server einen Partnerschaftskanal erstellen?", [channelButton(updated || row), new ButtonBuilder().setCustomId("vexpartner:activate:" + row.id).setLabel("Ohne Kanal aktivieren").setStyle(ButtonStyle.Secondary)]);
      return "Kontakt akzeptiert. Der Serverinhaber wurde bestätigt. Die anfragende Seite erhält jetzt die Freigabe zur Aktivierung.";
    }
    if (owner) {
      const ownerButtons = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("vexpartner:owner_accept:" + row.id).setLabel("Partnerschaft genehmigen").setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId("vexpartner:owner_decline:" + row.id).setLabel("Ablehnen").setStyle(ButtonStyle.Danger)
      );
      const sent = await owner.send({ content: "VEXORA-Partnerschaftsanfrage für **" + row.target_server_name + "**. Der Ansprechpartner hat bereits zugestimmt. Als Serverinhaber möchtest du diese Partnerschaft genehmigen?", components: [ownerButtons] }).then(() => true).catch(() => false);
      if (sent) {
        await patch(row.id, { status: "owner_approval_pending", owner_user_id: owner.id });
        return "Kontakt akzeptiert. Der Serverinhaber wurde um eine separate Genehmigung gebeten.";
      }
    }
  }
  const selfButtons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("vexpartner:self_owner:" + row.id).setLabel("Ich bin Inhaber oder autorisiert").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId("vexpartner:owner_decline:" + row.id).setLabel("Nicht genehmigen").setStyle(ButtonStyle.Danger)
  );
  const contact = await interaction.client.users.fetch(row.contact_user_id).catch(() => null);
  await contact?.send({ content: "Der Bot ist nicht auf dem Partner-Server verfügbar und kann dessen Inhaber daher nicht technisch prüfen. Wenn du Serverinhaber bist oder ausdrücklich für ihn genehmigen darfst, kannst du dies hier bestätigen. Diese Bestätigung wird als nicht technisch verifiziert gespeichert.", components: [selfButtons] }).catch(() => null);
  await patch(row.id, { status: "owner_approval_pending", owner_approval_method: "awaiting_contact_attestation" });
  return "Kontakt akzeptiert. Da VEXORA Bot nicht auf dem Partner-Server ist, kann der Inhaber nicht automatisch geprüft werden. Der Kontakt erhält eine gekennzeichnete Selbstbestätigung.";
}

export async function handlePartnershipInteraction(interaction) {
  if (interaction.isChatInputCommand() && interaction.commandName === "partnerschaft") {
    if (!interaction.guildId || !interaction.guild) return ephemeral(interaction, "Partnerschaften können nur auf einem Server verwaltet werden.");
    const sub = interaction.options.getSubcommand();
    if (sub === "anzeigen") {
      const rows = await db("GET", { initiator_guild_id: "eq." + interaction.guildId, status: "eq.active", select: "id,target_server_name,target_server_id,invite_url,channel_id,created_at", order: "created_at.desc", limit: "10" });
      if (!rows.length) return ephemeral(interaction, "Auf diesem Server sind noch keine aktiven Partnerschaften eingetragen.");
      const embed = new EmbedBuilder().setColor(0x2878ff).setTitle("VEXORA · Aktive Partnerschaften");
      const components = [];
      for (const row of rows) {
        embed.addFields({ name: row.target_server_name, value: "Server-ID: " + row.target_server_id + (row.channel_id ? "\nKanal: <#" + row.channel_id + ">" : "") + "\nSeit: <t:" + Math.floor(Date.parse(row.created_at) / 1000) + ":d>", inline: false });
        if (row.invite_url && validInvite(row.invite_url)) components.push(new ButtonBuilder().setLabel("Beitreten · " + row.target_server_name.slice(0, 35)).setStyle(ButtonStyle.Link).setURL(validInvite(row.invite_url)));
      }
      return interaction.reply({ embeds: [embed], components: components.length ? [new ActionRowBuilder().addComponents(...components.slice(0, 5))] : [], flags: MessageFlags.Ephemeral });
    }
    if (sub === "neu") {
      if (!await canCreate(interaction)) return ephemeral(interaction, "Nur Server-Owner, Administratoren oder ausdrücklich konfigurierte Partnerschaftsverantwortliche dürfen Anfragen erstellen.");
      const serverName = interaction.options.getString("servername", true).trim();
      const serverId = interaction.options.getString("server_id", true).trim();
      const contactId = interaction.options.getString("kontakt_id", true).trim();
      const inviteInput = interaction.options.getString("einladung");
      const invite = inviteInput ? validInvite(inviteInput) : null;
      if (!/^\d{17,20}$/.test(serverId) || !/^\d{17,20}$/.test(contactId)) return ephemeral(interaction, "Server-ID und Kontakt-ID müssen gültige Discord-IDs sein.");
      if (inviteInput && !invite) return ephemeral(interaction, "Bitte gib einen gültigen Discord-Einladungslink an (discord.gg oder discord.com/invite).");
      if (serverId === interaction.guildId) return ephemeral(interaction, "Du kannst deinen eigenen Server nicht als Partner-Server eintragen.");
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const contact = await interaction.client.users.fetch(contactId).catch(() => null);
      if (!contact) return interaction.editReply("Der Kontakt konnte nicht gefunden werden.");
      const rows = await db("POST", {}, {
        initiator_guild_id: interaction.guildId, initiator_user_id: interaction.user.id,
        requester_user_id: interaction.user.id, target_server_id: serverId,
        target_server_name: serverName, contact_user_id: contactId,
        invite_url: invite, status: "contact_pending"
      }, "return=representation");
      const row = rows[0];
      if (!row) throw new Error("Partnerschaftsanfrage konnte nicht gespeichert werden.");
      const buttons = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("vexpartner:contact_accept:" + row.id).setLabel("Annehmen").setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId("vexpartner:contact_decline:" + row.id).setLabel("Ablehnen").setStyle(ButtonStyle.Danger)
      );
      try {
        await contact.send({ content: "🤝 **VEXORA-Partnerschaftsanfrage**\nServer: **" + serverName + "**\nServer-ID: " + serverId + "\nAngefragt von: **" + interaction.guild.name + "**\n\nMöchtest du als Ansprechpartner die Anfrage annehmen? Die Partnerschaft wird erst nach der erforderlichen Inhaberfreigabe aktiv.", components: [buttons], allowedMentions: { parse: [] } });
      } catch {
        await patch(row.id, { status: "contact_dm_failed" });
        return interaction.editReply("Anfrage wurde gespeichert, aber die DM konnte nicht zugestellt werden. Bitte prüfe die Kontakt-ID und die DM-Einstellungen. Es wurde keine Zustimmung angenommen.");
      }
      return interaction.editReply("Partnerschaftsanfrage wurde gespeichert und an den Kontakt per DM gesendet. Sie ist noch nicht aktiv.");
    }
  }

  if (interaction.isButton() && interaction.customId.startsWith("vexpartner:")) {
    const [, action, id] = interaction.customId.split(":");
    const row = await getOne(id);
    if (!row) return ephemeral(interaction, "Diese Partnerschaftsanfrage wurde nicht gefunden.");
    const updateMessage = async (text, components = []) => interaction.update({ content: text, components, embeds: [] });
    if (action === "contact_accept" || action === "contact_decline") {
      if (interaction.user.id !== row.contact_user_id) return ephemeral(interaction, "Diese Anfrage ist für einen anderen Kontakt bestimmt.");
      if (row.status !== "contact_pending") return ephemeral(interaction, "Diese Anfrage wurde bereits bearbeitet.");
      if (action === "contact_decline") {
        await patch(id, { status: "declined", contact_decided_at: new Date().toISOString() });
        await notifyRequester(interaction.client, row, "Die Partnerschaftsanfrage für **" + row.target_server_name + "** wurde vom Kontakt abgelehnt.");
        return updateMessage("Du hast die Partnerschaftsanfrage abgelehnt.");
      }
      await patch(id, { status: "contact_accepted", contact_accepted_at: new Date().toISOString() });
      const result = await afterContactAcceptance(interaction, row);
      await notifyRequester(interaction.client, row, "Der Kontakt hat die Partnerschaftsanfrage für **" + row.target_server_name + "** angenommen. " + result);
      return updateMessage("Du hast zugestimmt. Die Anfrage wartet jetzt auf die Inhaberfreigabe.");
    }
    if (action === "owner_accept" || action === "owner_decline" || action === "self_owner") {
      if (action !== "self_owner" && row.owner_user_id && interaction.user.id !== row.owner_user_id) return ephemeral(interaction, "Nur der angefragte Serverinhaber darf diese Entscheidung treffen.");
      if (action === "self_owner" && interaction.user.id !== row.contact_user_id) return ephemeral(interaction, "Nur der eingetragene Ansprechpartner darf diese Bestätigung abgeben.");
      if (row.status !== "owner_approval_pending") return ephemeral(interaction, "Diese Anfrage wartet nicht mehr auf eine Inhaberfreigabe.");
      if (action === "owner_decline") {
        await patch(id, { status: "owner_declined", owner_approved_at: null });
        await notifyRequester(interaction.client, row, "Die Inhaberfreigabe für **" + row.target_server_name + "** wurde abgelehnt.");
        return updateMessage("Die Partnerschaft wurde vom Inhaber abgelehnt.");
      }
      const method = action === "self_owner" ? "contact_self_attested" : "verified_guild_owner";
      const updated = await patch(id, { status: "owner_approved", owner_approved_by: interaction.user.id, owner_approved_at: new Date().toISOString(), owner_approval_method: method });
      await notifyRequester(interaction.client, updated || row, "Die Inhaberfreigabe für **" + row.target_server_name + "** liegt vor. Möchtest du auf deinem Server einen Partnerschaftskanal erstellen?", [channelButton(updated || row), new ButtonBuilder().setCustomId("vexpartner:activate:" + id).setLabel("Ohne Kanal aktivieren").setStyle(ButtonStyle.Secondary)]);
      return updateMessage(action === "self_owner" ? "Deine nicht technisch verifizierte Bestätigung wurde gespeichert." : "Die Inhaberfreigabe wurde gespeichert.");
    }
    if (action === "create_channel" || action === "activate") {
      if (interaction.user.id !== row.requester_user_id || interaction.guildId !== row.initiator_guild_id) return ephemeral(interaction, "Nur die anfragende Person auf dem ursprünglichen Server darf diese Aktion ausführen.");
      const guild = await interaction.client.guilds.fetch(row.initiator_guild_id).catch(() => null);
      const member = await guild?.members.fetch(interaction.user.id).catch(() => null);
      const env = guild ? await getGuildEnv(guild.id) : {};
      const extraIds = (process.env.VEXORA_PARTNERSHIP_ROLE_IDS || "").split(",").map(x => x.trim()).filter(Boolean);
      if (!guild || !member || !(isOwner(member, env) || isModerator(member, env) || member.roles.cache.some(role => extraIds.includes(role.id)))) return ephemeral(interaction, "Dir fehlt die Berechtigung, die Partnerschaft auf dem ursprünglichen Server zu aktivieren.");
      if (row.status !== "owner_approved") return ephemeral(interaction, "Die Kontakt- und Inhaberfreigabe fehlt noch.");
      let channelId = null;
      if (action === "create_channel") {
        const channel = await guild.channels.create({ name: "partnerschaft-" + row.target_server_name.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").slice(0, 70), type: 0, reason: "VEXORA-Partnerschaft auf dem anfragenden Server" });
        channelId = channel.id;
        await channel.send({ content: "🤝 **Partnerschaft mit " + row.target_server_name + "**\nDiese Partnerschaft wurde nach Kontakt- und Inhaberfreigabe auf diesem Server eingerichtet.\n" + (row.invite_url ? "Einladungslink: " + row.invite_url : "Noch kein Einladungslink hinterlegt."), allowedMentions: { parse: [] } });
      }
      await patch(id, { status: "active", channel_id: channelId, channel_created_at: channelId ? new Date().toISOString() : null, activated_at: new Date().toISOString() });
      await notifyRequester(interaction.client, row, "✅ Die Partnerschaft mit **" + row.target_server_name + "** ist jetzt aktiv." + (channelId ? " Kanal: <#" + channelId + ">." : ""));
      return updateMessage(action === "create_channel" ? "Partnerschaft aktiviert. Der Kanal wurde ausschließlich auf deinem Server erstellt." : "Partnerschaft ohne zusätzlichen Kanal aktiviert.");
    }
  }
  return false;
}
