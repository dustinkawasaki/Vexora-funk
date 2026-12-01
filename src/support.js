import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder,
  ModalBuilder, TextInputBuilder, TextInputStyle, StringSelectMenuBuilder,
  MessageFlags, PermissionsBitField
} from "discord.js";
import { getGuildSettings } from "./config/guildConfig.js";

const dbUrl = () => process.env.SUPABASE_URL;
const dbKey = () => process.env.SUPABASE_SERVICE_ROLE_KEY;
async function db(path, options = {}) {
  if (!dbUrl() || !dbKey()) throw new Error("Die Support-Datenbank ist nicht eingerichtet.");
  const url = new URL("/rest/v1/" + path, dbUrl());
  for (const [k,v] of Object.entries(options.params || {})) url.searchParams.set(k, v);
  const response = await fetch(url, {
    method: options.method || "GET",
    headers: { apikey: dbKey(), Authorization: "Bearer " + dbKey(), "Content-Type": "application/json", Prefer: options.prefer || "return=representation" },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) })
  });
  const raw = await response.text();
  if (!response.ok) throw new Error("Support-Datenbankfehler (" + response.status + "): " + raw.slice(0,180));
  return raw ? JSON.parse(raw) : [];
}
async function claimSupportCooldown(guildId, userId) {
  const response = await fetch(new URL("/rest/v1/rpc/vexora_claim_support_cooldown", dbUrl()), {
    method: "POST",
    headers: { apikey: dbKey(), Authorization: "Bearer " + dbKey(), "Content-Type": "application/json" },
    body: JSON.stringify({ p_guild_id: guildId, p_user_id: userId, p_cooldown_seconds: 60 })
  });
  if (!response.ok) throw new Error("Support-Schutz konnte nicht geprüft werden (" + response.status + ").");
  return await response.json() === true;
}
async function botRole(userId) {
  const rows = await db("vexora_bot_users", { params: { user_id: "eq." + userId, select: "bot_role,global_banned" } });
  const row = rows[0];
  return row && !row.global_banned && ["teammitglied","admin","moderator"].includes(row.bot_role) ? row.bot_role : null;
}
async function supportStaff(client, guildId) {
  const rows = await db("vexora_bot_users", { params: { select: "user_id,bot_role,global_banned", bot_role: "in.(teammitglied,admin,moderator)" } });
  const guild = await client.guilds.fetch(guildId);
  const staff = [];
  for (const row of rows) {
    if (row.global_banned) continue;
    const member = await guild.members.fetch(row.user_id).catch(() => null);
    if (member) staff.push(member);
  }
  return staff;
}
const ephemeral = (interaction, content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });
const getCase = async id => (await db("vexora_support_cases", { params: { id: "eq." + id, select: "*" } }))[0] || null;
async function updateCase(id, filter, patch) {
  return db("vexora_support_cases", { method: "PATCH", params: { id: "eq." + id, ...filter, select: "*" }, body: patch });
}
function caseEmbed(row) {
  return new EmbedBuilder().setColor(row.priority ? 0xf3c879 : 0x78a6ff)
    .setTitle("VEXORA Support · Fall #" + row.case_number)
    .addFields(
      { name: "Discord-ID", value: row.creator_id, inline: true },
      { name: "Discord-Name", value: row.creator_name.slice(0,100), inline: true },
      { name: "Betreff", value: row.subject.slice(0,256), inline: false },
      { name: "Kategorie", value: row.category, inline: true },
      { name: "Status", value: row.status, inline: true },
      { name: "Beschreibung", value: row.description.slice(0,1000), inline: false },
      { name: "Zuständig", value: row.assigned_user_id ? "<@" + row.assigned_user_id + ">" : "Noch nicht übernommen", inline: true }
    ).setTimestamp(new Date(row.created_at));
}
function staffCardButtons(row) {
  const buttons = [];
  if (row.status === "open" && !row.assigned_user_id) buttons.push(new ButtonBuilder().setCustomId("vxs:claim:" + row.id).setLabel("Übernehmen").setStyle(ButtonStyle.Success));
  if (row.assigned_user_id && row.status !== "closed") buttons.push(new ButtonBuilder().setCustomId("vxs:manage:" + row.id).setLabel("Fall verwalten").setStyle(ButtonStyle.Primary));
  return buttons.length ? [new ActionRowBuilder().addComponents(buttons)] : [];
}
async function refreshStaffCard(client, row) {
  if (!row.staff_channel_id || !row.staff_message_id) return;
  const channel = await client.channels.fetch(row.staff_channel_id).catch(() => null);
  const message = channel?.isTextBased() ? await channel.messages.fetch(row.staff_message_id).catch(() => null) : null;
  if (message) await message.edit({ embeds: [caseEmbed(row)], components: staffCardButtons(row) }).catch(() => null);
}
async function setTicketAccess(channel, guild, creatorId, supporterId) {
  const botMember = guild.members.me || await guild.members.fetchMe();
  const overwrites = [
    { id: guild.roles.everyone.id, deny: [PermissionsBitField.Flags.ViewChannel] },
    { id: creatorId, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ReadMessageHistory, PermissionsBitField.Flags.AttachFiles] },
    { id: botMember.id, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ReadMessageHistory, PermissionsBitField.Flags.ManageChannels] }
  ];
  if (supporterId) overwrites.push({ id: supporterId, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ReadMessageHistory] });
  await channel.permissionOverwrites.set(overwrites);
}
async function makeTicket(interaction, values) {
  const guild = interaction.guild;
  const settings = await getGuildSettings(guild.id);
  const staffChannelId = settings.supportChannelId || process.env.SUPPORT_CHANNEL_ID;
  if (!staffChannelId) return ephemeral(interaction, "Das globale Support-System ist noch nicht eingerichtet. Der Owner muss zuerst einen Staff-Kanal im Dashboard auswählen.");
  const staffChannel = await guild.channels.fetch(staffChannelId).catch(() => null);
  if (!staffChannel?.isTextBased()) return ephemeral(interaction, "Der eingestellte Staff-Kanal wurde nicht gefunden. Bitte informiere den Owner.");
  if (!await claimSupportCooldown(guild.id, interaction.user.id)) return ephemeral(interaction, "Du hast gerade einen Supportfall erstellt. Bitte warte 60 Sekunden, bevor du einen weiteren öffnest.");
  const category = await guild.channels.create({ name: "support-" + interaction.user.username.toLowerCase().replace(/[^a-z0-9-]/g,"").slice(0,18) + "-" + Date.now().toString().slice(-4), type: ChannelType.GuildText, reason: "VEXORA Supportfall von " + interaction.user.tag });
  await setTicketAccess(category, guild, interaction.user.id, null);
  const rows = await db("vexora_support_cases", { method: "POST", body: {
    guild_id: guild.id, creator_id: interaction.user.id, creator_name: interaction.user.tag,
    subject: values.subject, category: values.category, description: values.description,
    ticket_channel_id: category.id, status: "open"
  }});
  const row = rows[0];
  if (!row) throw new Error("Der Supportfall konnte nicht gespeichert werden.");
  const ticketEmbed = new EmbedBuilder().setColor(0x78a6ff).setTitle("Dein VEXORA-Supportfall #" + row.case_number)
    .setDescription("Deine Anfrage wurde erstellt. Ein Supportmitglied wird sie übernehmen.\n\n**Betreff:** " + values.subject + "\n**Kategorie:** " + values.category + "\n\n" + values.description);
  await category.send({ content: "<@" + interaction.user.id + "> Dein Ticket wurde erstellt.", embeds: [ticketEmbed], allowedMentions: { users: [interaction.user.id] } });
  const staffMessage = await staffChannel.send({ embeds: [caseEmbed(row)], components: staffCardButtons(row), allowedMentions: { parse: [] } });
  const saved = await updateCase(row.id, {}, { staff_channel_id: staffChannel.id, staff_message_id: staffMessage.id });
  if (saved[0]) await refreshStaffCard(interaction.client, saved[0]);
  await interaction.editReply({ content: "Dein Supportfall wurde erstellt: <#" + category.id + ">." }).catch(()=>null);
  await interaction.user.send("Dein VEXORA-Supportfall #" + row.case_number + " wurde erstellt. Hier geht es zum Ticket: " + category.toString()).catch(()=>null);
}
async function claimCase(interaction, id) {
  const row = await getCase(id);
  if (!row || row.guild_id !== interaction.guildId) return ephemeral(interaction, "Dieser Supportfall wurde nicht gefunden.");
  if (!await botRole(interaction.user.id)) return ephemeral(interaction, "Zugriff verweigert. Du besitzt keine freigegebene VEXORA-Supportrolle.");
  if (row.status !== "open" || row.assigned_user_id) return ephemeral(interaction, "Dieser Fall wurde bereits übernommen oder geschlossen.");
  const changed = await updateCase(id, { assigned_user_id: "is.null", status: "eq.open" }, { assigned_user_id: interaction.user.id, assigned_name: interaction.user.tag, status: "assigned" });
  if (!changed[0]) return ephemeral(interaction, "Dieser Fall wurde gerade von einer anderen Person übernommen.");
  const updated = changed[0], channel = await interaction.guild.channels.fetch(updated.ticket_channel_id).catch(()=>null);
  if (channel) {
    await setTicketAccess(channel, interaction.guild, updated.creator_id, interaction.user.id);
    await channel.send("<@" + interaction.user.id + "> hat den Fall übernommen und wird dir nun weiterhelfen.");
  }
  await refreshStaffCard(interaction.client, updated);
  await ephemeral(interaction, "Du hast Fall #" + updated.case_number + " übernommen.").catch(()=>null);
  await interaction.followUp({ content: "Der Fall wurde von <@" + interaction.user.id + "> übernommen.", ephemeral: false }).catch(()=>null);
}
async function assignedOnly(interaction, row) {
  if (row.assigned_user_id !== interaction.user.id) {
    await ephemeral(interaction, "Zugriff verweigert. Dieser Fall gehört aktuell " + (row.assigned_user_id ? "<@" + row.assigned_user_id + ">" : "niemandem") + ".");
    return false;
  }
  return true;
}
async function manageCase(interaction, row) {
  if (!await assignedOnly(interaction,row)) return;
  const rowButtons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("vxs:priority:" + row.id).setLabel(row.priority ? "Priorität entfernen" : "Priorisieren").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("vxs:forward:" + row.id).setLabel("Weiterleiten").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("vxs:close:" + row.id).setLabel("Ticket schließen").setStyle(ButtonStyle.Danger)
  );
  await interaction.reply({ content: "Verwaltung für Fall #" + row.case_number + ".", components: [rowButtons], flags: MessageFlags.Ephemeral });
}
async function forwardOptions(interaction, row) {
  if (!await assignedOnly(interaction,row)) return;
  const staff = (await supportStaff(interaction.client,row.guild_id)).filter(m=>m.id!==interaction.user.id).slice(0,25);
  if (!staff.length) return ephemeral(interaction, "Es wurden keine weiteren freigegebenen Supportmitglieder auf diesem Server gefunden.");
  const menu = new StringSelectMenuBuilder().setCustomId("vxs:chooseforward:" + row.id).setPlaceholder("Supportmitglied auswählen").addOptions(staff.map(m=>({label:(m.user.globalName||m.user.username).slice(0,100),value:m.id})));
  await interaction.reply({ content: "Wähle die Person aus. Die Zuständigkeit wechselt erst nach deren Annahme.", components: [new ActionRowBuilder().addComponents(menu)], flags: MessageFlags.Ephemeral });
}
async function requestForward(interaction, row, targetId) {
  if (!await assignedOnly(interaction,row)) return;
  const targetRole = await botRole(targetId);
  const guild = interaction.guild;
  const target = await guild.members.fetch(targetId).catch(()=>null);
  if (!targetRole || !target) return ephemeral(interaction, "Diese Person ist kein freigegebenes Supportmitglied dieses Servers.");
  const expires = Date.now()+24*60*60*1000;
  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("vxs:acceptforward:" + row.id + ":" + targetId + ":" + expires).setLabel("Fall annehmen").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId("vxs:rejectforward:" + row.id + ":" + targetId + ":" + expires).setLabel("Ablehnen").setStyle(ButtonStyle.Danger)
  );
  await target.send({ content: "Dir wurde VEXORA-Supportfall #" + row.case_number + " von <@" + interaction.user.id + "> zur Übernahme angeboten. Die Zuständigkeit wechselt nur, wenn du annimmst.", components: [buttons] });
  await ephemeral(interaction, "Die Anfrage wurde per DM an " + target.user.tag + " gesendet. Bis zur Annahme bleibst du zuständig.");
}
async function decideForward(interaction, id, targetId, expires, accept) {
  if (interaction.user.id !== targetId || !/^\d+$/.test(expires) || Date.now()>Number(expires)) return ephemeral(interaction, "Diese Weiterleitungsanfrage ist ungültig oder abgelaufen.");
  const row = await getCase(id);
  if (!row || row.status === "closed") return ephemeral(interaction, "Dieser Fall ist nicht mehr offen.");
  if (!await botRole(targetId)) return ephemeral(interaction, "Deine Supportberechtigung ist nicht mehr aktiv.");
  if (!accept) return interaction.update({ content: "Du hast die Übernahme abgelehnt. Die bisherige Zuständigkeit bleibt bestehen.", components: [] });
  const changed = await updateCase(id, { assigned_user_id: "eq." + row.assigned_user_id, status: "eq.assigned" }, { assigned_user_id: targetId, assigned_name: interaction.user.tag });
  if (!changed[0]) return ephemeral(interaction, "Die Zuständigkeit wurde zwischenzeitlich geändert. Bitte frage erneut an.");
  const channel = await interaction.client.channels.fetch(row.ticket_channel_id).catch(()=>null);
  if (channel?.isTextBased()) {
    await setTicketAccess(channel, channel.guild, row.creator_id, targetId);
    await channel.send("<@" + targetId + "> hat den Fall übernommen und wird dir nun weiterhelfen.");
  }
  await refreshStaffCard(interaction.client,changed[0]);
  await interaction.update({ content: "Du hast Fall #" + row.case_number + " angenommen. Du bist jetzt zuständig.", components: [] });
}
export async function handleSupportInteraction(i, client) {
  if (i.isChatInputCommand() && i.commandName === "vexora" && i.options.getSubcommand() === "support") {
    const modal = new ModalBuilder().setCustomId("vxs:create").setTitle("VEXORA Support");
    const subject = new TextInputBuilder().setCustomId("subject").setLabel("Betreff").setStyle(TextInputStyle.Short).setMaxLength(100).setRequired(true);
    const category = new TextInputBuilder().setCustomId("category").setLabel("Kategorie (z. B. Technik, Frage)").setStyle(TextInputStyle.Short).setMaxLength(50).setRequired(true);
    const description = new TextInputBuilder().setCustomId("description").setLabel("Beschreibung").setStyle(TextInputStyle.Paragraph).setMaxLength(1500).setRequired(true);
    modal.addComponents(new ActionRowBuilder().addComponents(subject),new ActionRowBuilder().addComponents(category),new ActionRowBuilder().addComponents(description));
    await i.showModal(modal); return true;
  }
  if (i.isModalSubmit() && i.customId === "vxs:create") {
    if (!i.guild) { await ephemeral(i,"Support funktioniert nur innerhalb eines Servers."); return true; }
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const values = { subject:i.fields.getTextInputValue("subject").trim(), category:i.fields.getTextInputValue("category").trim(), description:i.fields.getTextInputValue("description").trim() };
    try { await makeTicket(i,values); } catch(e) { console.error("VEXORA support create:",e); await i.editReply("Dein Supportfall konnte nicht erstellt werden: "+e.message.slice(0,180)).catch(()=>null); }
    return true;
  }
  if (i.isButton() && i.customId.startsWith("vxs:")) {
    const p=i.customId.split(":"), action=p[1], id=p[2];
    try {
      if (action==="claim") await claimCase(i,id);
      else if (action==="manage") { const row=await getCase(id); if(!row)return ephemeral(i,"Fall nicht gefunden."); await manageCase(i,row); }
      else if (action==="priority"||action==="close"||action==="forward") {
        const row=await getCase(id); if(!row)return ephemeral(i,"Fall nicht gefunden.");
        if(!await assignedOnly(i,row))return;
        if(action==="priority") { const changed=await updateCase(id,{assigned_user_id:"eq."+i.user.id,status:"neq.closed"},{priority:!row.priority}); if(!changed[0])return ephemeral(i,"Der Fall konnte nicht aktualisiert werden."); await refreshStaffCard(client,changed[0]); await ephemeral(i,changed[0].priority?"Fall wurde priorisiert.":"Priorität wurde entfernt."); }
        if(action==="close") { const changed=await updateCase(id,{assigned_user_id:"eq."+i.user.id,status:"neq.closed"},{status:"closed",closed_at:new Date().toISOString()}); if(!changed[0])return ephemeral(i,"Der Fall konnte nicht geschlossen werden."); const ch=await client.channels.fetch(row.ticket_channel_id).catch(()=>null); if(ch){await ch.send("Dieses Ticket wurde von <@"+i.user.id+"> geschlossen.");await ch.permissionOverwrites.edit(row.creator_id,{SendMessages:false}).catch(()=>null);} await refreshStaffCard(client,changed[0]); await ephemeral(i,"Ticket geschlossen."); }
        if(action==="forward") await forwardOptions(i,row);
      }
    } catch(e) { console.error("VEXORA support action:",e); if(i.isRepliable()&&!i.replied&&!i.deferred) await ephemeral(i,"Die Aktion ist fehlgeschlagen: "+e.message.slice(0,160)).catch(()=>null); }
    return true;
  }
  if (i.isStringSelectMenu() && i.customId.startsWith("vxs:chooseforward:")) {
    const id=i.customId.split(":")[2]; const row=await getCase(id);
    if(!row){await ephemeral(i,"Fall nicht gefunden.");return true;}
    await requestForward(i,row,i.values[0]); return true;
  }
  if (i.isButton() && (i.customId.startsWith("vxs:acceptforward:")||i.customId.startsWith("vxs:rejectforward:"))) {
    const p=i.customId.split(":"); await decideForward(i,p[2],p[3],p[4],p[1]==="acceptforward"); return true;
  }
  return false;
}
