require('dotenv').config();
const fs = require('node:fs/promises');
const path = require('node:path');
const { Client, GatewayIntentBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle, ChannelType, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { JsonDatabase } = require('./json-db');

if (!process.env.DISCORD_TOKEN) throw new Error('DISCORD_TOKEN absent du fichier .env');
const prisma = new JsonDatabase();
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers] });
const NAVY = 0x10243a;
const grades = ['Director','Deputy Director','Assistant Director','SAC','ASAC','Supervisory Special Agent','Senior Special Agent','Special Agent','Junior Special Agent','Trainee'];

const setting = async key => (await prisma.setting.findUnique({ where: { key } }))?.value ?? null;
const set = async (key, value) => prisma.setting.upsert({ where: { key }, create: { key, value: String(value) }, update: { value: String(value) } });
const dateKey = (date = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: process.env.TIMEZONE || 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
const nowParis = () => new Intl.DateTimeFormat('fr-FR', { timeZone: process.env.TIMEZONE || 'Europe/Paris', dateStyle: 'full', timeStyle: 'short' }).format(new Date());
const clean = value => String(value ?? '—').slice(0, 1000);
const embed = (title, description) => new EmbedBuilder().setColor(NAVY).setTitle(title).setDescription(description).setFooter({ text: 'Federal Investigation Bureau • Mirano RP' }).setTimestamp();
const dispatchEmbed = async (title, day, description) => {
  const [present,absent,late]=await Promise.all(['PRESENT','ABSENT','LATE'].map(status=>prisma.dispatchAttendance.count({where:{day,status}})));
  return embed(title,description).addFields({name:'Pointage des agents',value:`✅ Présent : **${present}**\n❌ Absent : **${absent}**\n⌛ En retard : **${late}**`}).setFooter({text:`Federal Investigation Bureau • Mirano RP • ${day}`});
};
const memberHasRole = (member,id) => Boolean(id && (member?.roles?.cache?.has(id) || (Array.isArray(member?.roles) && member.roles.includes(id))));
const isAdministrator = member => {
  if(member?.permissions?.has?.(PermissionFlagsBits.Administrator))return true;
  try{return (BigInt(member?.permissions ?? 0)&PermissionFlagsBits.Administrator)!==0n;}catch{return false;}
};
const respond = (i, content, ephemeral = true) => i.reply({ content, ...(ephemeral ? { flags: MessageFlags.Ephemeral } : {}) });
const isTextChannel = ch => Boolean(ch && (typeof ch.isTextBased === 'function' ? ch.isTextBased() : [ChannelType.GuildText,ChannelType.GuildAnnouncement,ChannelType.PublicThread,ChannelType.PrivateThread,ChannelType.AnnouncementThread].includes(ch.type)));
const audit = async (actorId, action, entity, entityId, details) => prisma.auditLog.create({ data: { actorId, action, entity, entityId: entityId == null ? null : String(entityId), details: String(details).slice(0, 2000) } }).catch(e => console.error('Journalisation impossible:', e.message));
const logChannel = async (guild, action, details) => {
  await audit(action.actorId, action.name, action.entity, action.id, details);
  const id = await setting('logChannelId');
  if (!id) return;
  const channel = await guild.channels.fetch(id).catch(() => null);
  if (isTextChannel(channel)) await channel.send({ embeds: [embed(`Journal • ${action.name}`, details)] }).catch(() => {});
};
const roleHas = (member, key) => {
  const id = configsCache[key];
  return memberHasRole(member,id);
};
const configsCache = Object.create(null);
async function syncConfig() {
  for (const k of ['agentsRoleId','recruitersRoleId','supervisorsRoleId','directionRoleId']) configsCache[k] = await setting(k);
}
const canManage = async (member, level = 'supervisors') => {
  await syncConfig();
  if (memberHasRole(member,process.env.FIB_COMMAND_ROLE_ID)) return true;
  if (isAdministrator(member)) return true;
  const keys = level === 'direction' ? ['directionRoleId'] : level === 'recruiters' ? ['recruitersRoleId','directionRoleId'] : ['supervisorsRoleId','directionRoleId'];
  return keys.some(k => roleHas(member, k));
};
const canUse = async (member) => { await syncConfig(); return memberHasRole(member,process.env.FIB_COMMAND_ROLE_ID) || isAdministrator(member) || ['agentsRoleId','recruitersRoleId','supervisorsRoleId','directionRoleId'].some(k => roleHas(member,k)); };
async function ensureAccess(i, level = 'supervisors') {
  if (await canManage(i.member, level)) return true;
  await respond(i, '⛔ Vous ne disposez pas du rôle FIB requis pour cette action.');
  return false;
}
async function requireAgent(i, badge) {
  const record = await prisma.agent.findUnique({ where: { badge } });
  if (!record || record.status !== 'ACTIF') { await respond(i, 'Matricule introuvable ou agent inactif.'); return null; }
  if (record.userId && record.userId !== i.user.id && !(await canManage(i.member))) { await respond(i, 'Ce matricule est associé à un autre compte.'); return null; }
  return record;
}
async function sendDispatch(guild, test = false) {
  const channelId = await setting('dispatchChannelId') || process.env.DISPATCH_CHANNEL_ID;
  const roleId = await setting('agentsRoleIdForDispatch') || await setting('agentsRoleId');
  const channel = channelId && await guild.channels.fetch(channelId).catch(() => null);
  if (!isTextChannel(channel)) throw new Error('Salon dispatch non configuré ou inaccessible. Utilisez /dispatch config.');
  const key = dateKey();
  if (!test) {
    try { await prisma.dispatchNotice.create({ data: { day: key } }); }
    catch (e) { if (e.code === 'P2002') return { duplicate: true }; throw e; }
  }
  try {
    const dayButtons = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`dispatch:present:${key}`).setLabel('Présent').setEmoji('✅').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`dispatch:absent:${key}`).setLabel('Absent').setEmoji('❌').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId(`dispatch:late:${key}`).setLabel('En retard').setEmoji('⌛').setStyle(ButtonStyle.Secondary));
    const message = await channel.send({ content: roleId ? `<@&${roleId}>` : undefined, allowedMentions: { roles: roleId ? [roleId] : [] }, embeds: [await dispatchEmbed(test ? 'TEST • DISPATCH FIB' : 'DISPATCH FIB', key, `Les agents du Federal Investigation Bureau sont informés qu’un dispatch aura lieu **aujourd’hui à 20 h 30**.\n\nMerci de vous présenter à l’heure et de consulter les consignes de votre hiérarchie.\n\n🕒 ${nowParis()}`)], components: test ? [] : [dayButtons] });
    if (!test) await prisma.dispatchNotice.update({ where: { day: key }, data: { messageId: message.id } });
    return { message };
  } catch (error) {
    if (!test) await prisma.dispatchNotice.delete({ where: { day: key } }).catch(() => {});
    throw error;
  }
}
async function dispatchTick() {
  try {
    const paused = (await setting('dispatchPaused')) === 'true';
    if (paused) return;
    const paris = new Intl.DateTimeFormat('en-GB', { timeZone: process.env.TIMEZONE || 'Europe/Paris', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
    if (paris < '19:00' || paris >= '20:30') return;
    const day = dateKey();
    if (await prisma.dispatchNotice.findUnique({ where: { day } })) return;
    const guild = await client.guilds.fetch(process.env.DISCORD_GUILD_ID).catch(() => null);
    if (guild) { const r = await sendDispatch(guild); if (r.duplicate) return; await audit(client.user.id, 'DISPATCH_AUTOMATIQUE', 'dispatch', day, `Annonce automatique du ${day}`); }
  } catch (error) { console.error('Dispatch automatique:', error); }
}
async function backup() {
  try {
    const dir = path.resolve(process.env.BACKUP_DIR || './backups');
    await fs.mkdir(dir, { recursive: true });
    const target = path.join(dir, `fib-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    await fs.copyFile(prisma.file,target);
    const files = (await fs.readdir(dir)).filter(n => /^fib-.*\.json$/.test(n)).sort().reverse();
    for (const stale of files.slice(30)) await fs.unlink(path.join(dir, stale)).catch(() => {});
    console.info('Sauvegarde JSON créée:', target);
  } catch (error) { console.error('Sauvegarde automatique:', error); }
}
async function publishRegulations() {
  const channelId=process.env.REGULATIONS_CHANNEL_ID; if(!channelId)return;
  const guild=await client.guilds.fetch(process.env.DISCORD_GUILD_ID).catch(()=>null); const channel=guild&&await guild.channels.fetch(channelId).catch(()=>null);
  if(!isTextChannel(channel)){console.error('REGULATIONS_CHANNEL_ID ne désigne pas un salon textuel accessible.');return;}
  const previous=await setting('regulationsMessageId'); if(previous&&await channel.messages.fetch(previous).catch(()=>null))return;
  const defaults=['Respecter le règlement général et les règles de roleplay de Mirano RP.','Conserver les dossiers et informations FIB dans les espaces autorisés.','Rester professionnel et respecter les autres membres en toutes circonstances.','Utiliser les fonctions du bot uniquement pour les activités RP du FIB.','Transmettre les décisions et comptes rendus aux rôles hiérarchiques prévus.','Les procédures et mandats gérés par ce bot sont exclusivement fictifs et RP.'].map((r,n)=>`**${n+1}.** ${r}`).join('\n\n');
  const rules=(process.env.REGULATIONS_TEXT?.trim()||defaults).slice(0,3900);
  const message=await channel.send({embeds:[embed('Règlement interne • FIB Mirano RP',rules)]}); await set('regulationsMessageId',message.id);
}
function textInput(id, label, style = TextInputStyle.Short, required = true, placeholder = '') {
  return new TextInputBuilder().setCustomId(id).setLabel(label.slice(0, 45)).setStyle(style).setRequired(required).setMaxLength(style === TextInputStyle.Paragraph ? 1000 : 100).setPlaceholder(placeholder.slice(0, 100));
}
const field = (modal, id, label, style, required = true) => modal.addComponents(new ActionRowBuilder().addComponents(textInput(id, label, style, required)));
function applicationEmbed(app) {
  return embed(`Candidature FIB #${app.id}`, `**Candidat :** <@${app.applicantId}>\n**Nom RP :** ${clean(app.rpName)}\n**Âge RP :** ${clean(app.rpAge)}\n**Identifiant Discord :** ${clean(app.discordId)}\n**Expérience RP :** ${clean(app.experience)}\n**Anciennes organisations :** ${clean(app.organizations)}\n**Motivations :** ${clean(app.motivations)}\n**Disponibilités :** ${clean(app.availability)}\n**Présentation :** ${clean(app.presentation)}\n\n**Statut :** ${app.status}`);
}
function applicationButtons(id, disabled = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`app:accept:${id}`).setLabel('Accepter').setEmoji('✅').setStyle(ButtonStyle.Success).setDisabled(disabled),
    new ButtonBuilder().setCustomId(`app:reject:${id}`).setLabel('Refuser').setEmoji('❌').setStyle(ButtonStyle.Danger).setDisabled(disabled),
    new ButtonBuilder().setCustomId(`app:interview:${id}`).setLabel('Convoquer en entretien').setEmoji('📞').setStyle(ButtonStyle.Primary).setDisabled(disabled));
}

client.once('clientReady', async () => {
  console.log(`Bot FIB connecté : ${client.user.tag}`);
  await syncConfig();
  if(process.env.DISPATCH_CHANNEL_ID && !(await setting('dispatchChannelId'))) await set('dispatchChannelId',process.env.DISPATCH_CHANNEL_ID);
  if(process.env.TICKET_CATEGORY_ID && !(await setting('ticketCategoryId'))) await set('ticketCategoryId',process.env.TICKET_CATEGORY_ID);
  if(process.env.TICKET_RECRUITER_ROLE_ID && !(await setting('recruitersRoleId'))) await set('recruitersRoleId',process.env.TICKET_RECRUITER_ROLE_ID);
  if(process.env.TICKET_DIRECTION_ROLE_ID && !(await setting('directionRoleId'))) await set('directionRoleId',process.env.TICKET_DIRECTION_ROLE_ID);
  await syncConfig();
  await publishRegulations();
  setInterval(dispatchTick, 60_000);
  setInterval(backup, Math.max(1, Number(process.env.BACKUP_INTERVAL_HOURS) || 24) * 3_600_000);
  await dispatchTick();
  await backup();
});

client.on('guildMemberAdd', async member => {
  try {
    if(member.user.bot)return;
    if (process.env.AUTO_ROLE_ID) await member.roles.add(process.env.AUTO_ROLE_ID, 'Attribution automatique du rôle FIB').catch(error => console.error('Attribution du rôle automatique:',error.message));
    if (process.env.WELCOME_CHANNEL_ID) {
      const channel=await member.guild.channels.fetch(process.env.WELCOME_CHANNEL_ID).catch(()=>null);
      if(isTextChannel(channel)) await channel.send({embeds:[embed('Bienvenue sur Mirano RP',`Bienvenue ${member} ! Prends connaissance du règlement et des consignes du serveur. Bonne immersion sur Mirano RP.`)],allowedMentions:{users:[member.id]}});
    }
  } catch(error) { console.error('Accueil du nouveau membre:',error); }
});

client.on('interactionCreate', async i => {
  try {
    if (i.isChatInputCommand()) return await command(i);
    if (i.isButton()) return await button(i);
    if (i.isModalSubmit()) return await modal(i);
  } catch (error) {
    console.error('Erreur d’interaction:', error);
    const message = 'Une erreur est survenue pendant le traitement. Consultez les journaux du bot.';
    if (i.deferred || i.replied) await i.followUp({ content: message, flags: MessageFlags.Ephemeral }).catch(() => {});
    else await i.reply({ content: message, flags: MessageFlags.Ephemeral }).catch(() => {});
  }
});

async function command(i) {
  const allowedRole=process.env.FIB_COMMAND_ROLE_ID;
  if(!allowedRole)return respond(i,'Les commandes sont désactivées : configurez FIB_COMMAND_ROLE_ID dans le fichier .env, puis redémarrez le bot.');
  if(!memberHasRole(i.member,allowedRole))return respond(i,'⛔ Un seul rôle est autorisé à utiliser les commandes du bot.');
  const group = i.commandName, action = i.options.getSubcommand();
  if (group === 'fib') {
    if (action === 'help') return i.reply({ flags: MessageFlags.Ephemeral, embeds: [embed('Guide FIB', '**Dispatch :** /dispatch config, annoncer, test, pause, reprendre\n**Recrutement :** /recrutement config, panneau\n**Personnel :** /agent ajouter, retirer, consulter, modifier, promouvoir, sanctionner, liste\n**Dossiers :** /dossier enquêtes et opérations\n**Rapports :** /rapport creer, consulter, liste\n**Service :** /service commencer, terminer, statut, historique\n**Mandats RP :** /mandat demander, liste\n**Configuration :** /fib setup, config\n\nLes écritures administratives sont réservées aux rôles superviseurs ou direction configurés.')] });
    if (action === 'setup') {
      if (!(await canManage(i.member,'direction'))) return ensureAccess(i,'direction');
      for (const [key,opt] of [['agentsRoleId','agents'],['recruitersRoleId','recruteurs'],['supervisorsRoleId','superviseurs'],['directionRoleId','direction']]) await set(key,i.options.getRole(opt).id);
      if(i.options.getChannel('logs')) await set('logChannelId',i.options.getChannel('logs').id);
      await syncConfig(); await audit(i.user.id,'CONFIGURATION','roles',i.guildId,'Rôles FIB configurés.');
      return respond(i,'Configuration des rôles enregistrée. Configurez ensuite dispatch et recrutement.');
    }
    if (action === 'config') { if(!(await ensureAccess(i,'direction')))return; const keys=[['Agents','agentsRoleId','role'],['Recruteurs','recruitersRoleId','role'],['Superviseurs','supervisorsRoleId','role'],['Direction','directionRoleId','role'],['Salon dispatch','dispatchChannelId','channel'],['Rôle dispatch','agentsRoleIdForDispatch','role'],['Panneau recrutement','recruitmentChannelId','channel'],['Catégorie tickets','ticketCategoryId','category'],['Journaux','logChannelId','channel']]; const lines=await Promise.all(keys.map(async ([label,k,type])=>{const v=await setting(k);return `**${label} :** ${v?type==='channel'?`<#${v}>`:type==='category'?`ID ${v}`:`<@&${v}>`:'Non configuré'}`})); return i.reply({flags:MessageFlags.Ephemeral,embeds:[embed('Configuration FIB',lines.join('\n'))]}); }
  }
  if (group === 'dispatch') {
    if (!(await ensureAccess(i,'supervisors'))) return;
    if (action === 'config') { const ch=i.options.getChannel('salon'); await set('dispatchChannelId',ch.id); await set('agentsRoleIdForDispatch',i.options.getRole('role').id); return respond(i,`Dispatch configuré dans ${ch} avec le rôle ${i.options.getRole('role')}.`); }
    if (action === 'pause') { await set('dispatchPaused','true'); return respond(i,'Annonces automatiques suspendues.'); }
    if (action === 'reprendre') { await set('dispatchPaused','false'); return respond(i,'Annonces automatiques reprises.'); }
    const result=await sendDispatch(i.guild,action==='test');
    if (result.duplicate) return respond(i,'Une annonce a déjà été envoyée aujourd’hui.');
    await logChannel(i.guild,{actorId:i.user.id,name:action==='test'?'DISPATCH_TEST':'DISPATCH_MANUEL',entity:'dispatch',id:dateKey()},`Annonce ${action==='test'?'de test':'manuelle'} publiée par <@${i.user.id}>.`);
    return respond(i,action==='test'?'Annonce de test envoyée.':'Annonce dispatch envoyée.');
  }
  if (group === 'recrutement') {
    if (!(await ensureAccess(i,'direction'))) return;
    if (action === 'config') { const panel=i.options.getChannel('salon'),category=i.options.getChannel('categorie'),recruiters=i.options.getRole('recruteurs'),direction=i.options.getRole('direction'); if(!isTextChannel(panel))return respond(i,'Le champ salon doit désigner un salon textuel.'); if(category?.type!==ChannelType.GuildCategory)return respond(i,'Le champ catégorie doit désigner une catégorie Discord.'); await set('recruitmentChannelId',panel.id); await set('ticketCategoryId',category.id); await set('recruitersRoleId',recruiters.id); await set('directionRoleId',direction.id); await syncConfig(); return respond(i,`Configuration enregistrée : panneau ${panel}, tickets dans **${category.name}**, recruteurs ${recruiters}, direction ${direction}.`); }
    const recruitmentChannelId=await setting('recruitmentChannelId') || process.env.RECRUITMENT_CHANNEL_ID;
    if(!recruitmentChannelId || !/^\d{17,20}$/.test(recruitmentChannelId))return respond(i,'Aucun identifiant de salon de panneau valide n’est enregistré. Relancez /recrutement config, puis choisissez le salon texte du panneau.');
    const ch=await i.guild.channels.fetch(recruitmentChannelId).catch(error=>{console.error(`Salon recrutement inaccessible (${recruitmentChannelId}):`,error.message);return null;});
    if (!ch)return respond(i,`Le salon configuré (${recruitmentChannelId}) est introuvable ou inaccessible. Vérifiez l’identifiant et les permissions du bot, puis relancez /recrutement config.`);
    if (!isTextChannel(ch)) return respond(i,`Le salon configuré (<#${recruitmentChannelId}>) n’est pas un salon textuel utilisable. Choisissez un salon textuel avec /recrutement config.`);
    await ch.send({embeds:[embed('Recrutement • Federal Investigation Bureau','Vous souhaitez rejoindre le FIB de Mirano RP ? Déposez votre candidature en cliquant ci-dessous. Veillez à fournir des informations RP complètes et exactes.')],components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('ticket:create').setLabel('Déposer une candidature').setEmoji('🎫').setStyle(ButtonStyle.Primary))]});
    await audit(i.user.id,'PANNEAU_RECRUTEMENT','ticket',ch.id,'Panneau candidature publié.'); return respond(i,`Panneau publié dans ${ch}.`);
  }
  if (group === 'agent') return agents(i,action);
  if (group === 'dossier') return cases(i,action);
  if (group === 'rapport') return reports(i,action);
  if (group === 'service') return service(i,action);
  if (group === 'mandat') return warrants(i,action);
}

async function agents(i, action) {
  if(action==='liste'){ if(!(await canUse(i.member)))return ensureAccess(i,'supervisors'); const list=await prisma.agent.findMany({where:{status:'ACTIF'},orderBy:{badge:'asc'}}); return i.reply({flags:MessageFlags.Ephemeral,embeds:[embed('Agents actifs',list.length?list.map(a=>`**${a.badge}** • ${a.rpName} — ${a.grade}`).join('\n'):'Aucun agent actif.')]}); }
  if(action==='consulter'){ if(!(await canUse(i.member)))return ensureAccess(i,'supervisors'); const a=await prisma.agent.findUnique({where:{badge:i.options.getString('matricule')}}); if(!a)return respond(i,'Matricule introuvable.'); const [promos,discipline]=await Promise.all([prisma.promotion.findMany({where:{badge:a.badge},orderBy:{createdAt:'desc'},take:10}),prisma.discipline.findMany({where:{badge:a.badge},orderBy:{createdAt:'desc'},take:10})]); return i.reply({flags:MessageFlags.Ephemeral,embeds:[embed(`Dossier agent • ${a.badge}`,`**Nom RP :** ${a.rpName}\n**Grade :** ${a.grade}\n**Statut :** ${a.status}\n**Recruté le :** ${a.recruitedAt.toLocaleDateString('fr-FR')}\n**Discord :** ${a.userId?`<@${a.userId}>`:'Non lié'}\n\n**Promotions**\n${promos.map(p=>`${p.fromGrade} → ${p.toGrade} (${p.createdAt.toLocaleDateString('fr-FR')})`).join('\n')||'Aucune'}\n\n**Discipline**\n${discipline.map(d=>`${d.action} : ${d.reason}`).join('\n')||'Aucune'}`)]}); }
  if(!(await ensureAccess(i,'supervisors')))return;
  const badge=i.options.getString('matricule');
  if(action==='ajouter'){ const data={rpName:i.options.getString('nom_rp'),badge:i.options.getString('matricule'),grade:i.options.getString('grade'),userId:i.options.getUser('discord')?.id||null}; const a=await prisma.agent.create({data}); await logChannel(i.guild,{actorId:i.user.id,name:'AGENT_AJOUTE',entity:'agent',id:a.badge},`${a.rpName} • ${a.badge} • ${a.grade}`); return respond(i,`Agent ${a.rpName} ajouté avec le matricule ${a.badge}.`); }
  if(action==='retirer'){ const a=await prisma.agent.update({where:{badge},data:{status:'INACTIF'}}); await prisma.discipline.create({data:{badge,action:'Retrait du service',reason:i.options.getString('motif'),actorId:i.user.id}}); await logChannel(i.guild,{actorId:i.user.id,name:'AGENT_RETIRE',entity:'agent',id:badge},`${a.rpName} retiré : ${i.options.getString('motif')}`); return respond(i,`Agent ${badge} désactivé.`); }
  if(action==='modifier'){ const data={}; for(const [k,o] of [['rpName','nom_rp'],['grade','grade'],['status','statut']]){const v=i.options.getString(o);if(v)data[k]=v;} const linked=i.options.getUser('discord'); if(linked)data.userId=linked.id; if(!Object.keys(data).length)return respond(i,'Indiquez au moins un champ à modifier.'); const old=await prisma.agent.findUnique({where:{badge}}); if(!old)return respond(i,'Matricule introuvable.'); const a=await prisma.agent.update({where:{badge},data}); if(data.grade)await prisma.promotion.create({data:{badge,fromGrade:old.grade,toGrade:data.grade,reason:'Modification du dossier agent',actorId:i.user.id}}); await logChannel(i.guild,{actorId:i.user.id,name:'AGENT_MODIFIE',entity:'agent',id:badge},JSON.stringify(data)); return respond(i,`Dossier ${a.badge} modifié.`); }
  if(action==='promouvoir'){ const a=await prisma.agent.findUnique({where:{badge}}); if(!a)return respond(i,'Matricule introuvable.'); const grade=i.options.getString('grade'); await prisma.$transaction([prisma.promotion.create({data:{badge,fromGrade:a.grade,toGrade:grade,reason:i.options.getString('motif'),actorId:i.user.id}}),prisma.agent.update({where:{badge},data:{grade}})]); await logChannel(i.guild,{actorId:i.user.id,name:'PROMOTION',entity:'agent',id:badge},`${a.grade} → ${grade} • ${i.options.getString('motif')}`); return respond(i,`${a.rpName} promu au grade ${grade}.`); }
  if(action==='sanctionner'){const a=await prisma.agent.findUnique({where:{badge}});if(!a)return respond(i,'Matricule introuvable.');const d=await prisma.discipline.create({data:{badge,action:i.options.getString('action'),reason:i.options.getString('motif'),actorId:i.user.id}});await logChannel(i.guild,{actorId:i.user.id,name:'SANCTION',entity:'agent',id:badge},`${a.rpName} • ${d.action} • ${d.reason}`);return respond(i,'Mention disciplinaire enregistrée.');}
}

async function cases(i, action) {
  if (action === 'creer') {
    if (!(await ensureAccess(i,'supervisors'))) return;
    const c=await prisma.caseFile.create({data:{name:i.options.getString('nom'),lead:i.options.getString('responsable'),suspects:i.options.getString('suspects')||'',participants:i.options.getString('participants')||''}});
    await logChannel(i.guild,{actorId:i.user.id,name:'ENQUETE_CREEE',entity:'enquete',id:c.id},`Dossier #${c.id} • ${c.name} • Responsable ${c.lead}`);
    return i.reply({embeds:[embed(`Enquête #${c.id}`,`**Nom :** ${c.name}\n**Responsable :** ${c.lead}\n**Suspects :** ${c.suspects||'—'}\n**Participants :** ${c.participants||'—'}\n**Statut :** ${c.status}`)],flags:MessageFlags.Ephemeral});
  }
  if (action === 'liste') { if(!(await canUse(i.member)))return ensureAccess(i,'supervisors'); const list=await prisma.caseFile.findMany({orderBy:{createdAt:'desc'},take:20}); return i.reply({flags:MessageFlags.Ephemeral,embeds:[embed('Enquêtes',list.map(c=>`**#${c.id} ${c.name}** • ${c.status} • Resp. ${c.lead}`).join('\n')||'Aucun dossier.') ]}); }
  if (action === 'operation_liste') { if(!(await canUse(i.member)))return ensureAccess(i,'supervisors'); const list=await prisma.operation.findMany({orderBy:{createdAt:'desc'},take:20}); return i.reply({flags:MessageFlags.Ephemeral,embeds:[embed('Opérations',list.map(c=>`**#${c.id} ${c.name}** • ${c.status} • ${c.date} • ${c.location}`).join('\n')||'Aucune opération.') ]}); }
  if (action === 'consulter') { if(!(await canUse(i.member)))return ensureAccess(i,'supervisors'); const c=await prisma.caseFile.findUnique({where:{id:i.options.getInteger('numero')}}); if(!c)return respond(i,'Dossier introuvable.'); return i.reply({flags:MessageFlags.Ephemeral,embeds:[embed(`Enquête #${c.id} • ${c.name}`,`**Responsable :** ${c.lead}\n**Participants :** ${c.participants||'—'}\n**Suspects :** ${c.suspects||'—'}\n**Informations / preuves :** ${c.information||'—'}\n**Chronologie :** ${c.timeline||'—'}\n**Statut :** ${c.status}\n**Rapport final :** ${c.finalReport||'—'}`)]}); }
  if (action === 'operation_consulter') { if(!(await canUse(i.member)))return ensureAccess(i,'supervisors'); const o=await prisma.operation.findUnique({where:{id:i.options.getInteger('numero')}}); if(!o)return respond(i,'Opération introuvable.'); return i.reply({flags:MessageFlags.Ephemeral,embeds:[embed(`Opération #${o.id} • ${o.name}`,`**Responsable :** ${o.lead}\n**Participants :** ${o.participants||'—'}\n**Date :** ${o.date}\n**Lieu :** ${o.location}\n**Description :** ${o.description}\n**Statut :** ${o.status}`)]}); }
  if (!(await ensureAccess(i,'supervisors'))) return;
  if (action === 'modifier') { const id=i.options.getInteger('numero'), data={}; for(const [k,o] of [['information','information'],['timeline','chronologie'],['suspects','suspects'],['participants','participants']]){const v=i.options.getString(o);if(v)data[k]=k==='timeline'?`${v}\n[${nowParis()}]`:v;} if(!Object.keys(data).length)return respond(i,'Indiquez au moins un champ à mettre à jour.'); const c=await prisma.caseFile.update({where:{id},data}); await logChannel(i.guild,{actorId:i.user.id,name:'ENQUETE_MODIFIEE',entity:'enquete',id},`${c.name} • ${Object.keys(data).join(', ')}`); return respond(i,`Dossier #${id} mis à jour.`); }
  if (action === 'cloturer') { const id=i.options.getInteger('numero'); const c=await prisma.caseFile.update({where:{id},data:{status:'CLOTURE',finalReport:i.options.getString('rapport')}}); await logChannel(i.guild,{actorId:i.user.id,name:'ENQUETE_CLOTUREE',entity:'enquete',id},c.name); return respond(i,`Dossier #${id} clôturé.`); }
  if (action === 'operation_creer') { const o=await prisma.operation.create({data:{name:i.options.getString('nom'),lead:i.options.getString('responsable'),participants:i.options.getString('participants')||'',date:i.options.getString('date'),location:i.options.getString('lieu'),description:i.options.getString('description')}}); await logChannel(i.guild,{actorId:i.user.id,name:'OPERATION_CREEE',entity:'operation',id:o.id},`${o.name} • ${o.date} • ${o.location}`); return respond(i,`Opération #${o.id} planifiée.`); }
  if (action === 'operation_modifier') { const id=i.options.getInteger('numero'),data={}; for(const [k,o] of [['status','statut'],['description','description'],['participants','participants']]){const v=i.options.getString(o);if(v)data[k]=v;} if(!Object.keys(data).length)return respond(i,'Indiquez au moins un champ à modifier.'); const o=await prisma.operation.update({where:{id},data}); await logChannel(i.guild,{actorId:i.user.id,name:'OPERATION_MODIFIEE',entity:'operation',id},`${o.name} • ${JSON.stringify(data)}`); return respond(i,`Opération #${id} mise à jour.`); }
}

async function reports(i, action) {
  if(action==='creer') {
    if(!(await canUse(i.member)))return ensureAccess(i,'supervisors');
    const m=new ModalBuilder().setCustomId('report:step1').setTitle('Rapport d’intervention • 1/2');
    field(m,'agent','Agent et nom RP'); field(m,'badge','Matricule'); field(m,'occurredAt','Date et heure'); field(m,'location','Lieu'); field(m,'involved','Personnes impliquées',TextInputStyle.Paragraph,false);
    return i.showModal(m);
  }
  if(action==='liste') { if(!(await canUse(i.member)))return ensureAccess(i,'supervisors'); const list=await prisma.interventionReport.findMany({orderBy:{createdAt:'desc'},take:20}); return i.reply({flags:MessageFlags.Ephemeral,embeds:[embed('Rapports récents',list.map(r=>`**#${r.id}** • ${r.agent} (${r.badge}) • ${r.occurredAt} • ${r.location}`).join('\n')||'Aucun rapport.') ]}); }
  if(!(await canUse(i.member)))return ensureAccess(i,'supervisors'); const r=await prisma.interventionReport.findUnique({where:{id:i.options.getInteger('numero')}}); if(!r)return respond(i,'Rapport introuvable.'); return i.reply({flags:MessageFlags.Ephemeral,embeds:[embed(`Rapport #${r.id}`,`**Agent :** ${r.agent} • ${r.badge}\n**Date :** ${r.occurredAt}\n**Lieu :** ${r.location}\n**Impliqués :** ${r.involved}\n**Description :** ${r.description}\n**Résultat :** ${r.result}\n**Agents présents :** ${r.witnesses}`)]});
}

async function service(i, action) {
  if(action==='statut') { if(!(await canUse(i.member)))return ensureAccess(i,'supervisors'); const active=await prisma.serviceShift.findMany({where:{endedAt:null},orderBy:{startedAt:'asc'}}); return i.reply({embeds:[embed('Agents en service',active.map(s=>`<@${s.userId}> • ${s.badge} • depuis ${s.startedAt.toLocaleTimeString('fr-FR')}`).join('\n')||'Aucun agent en service.')],flags:MessageFlags.Ephemeral}); }
  if(action==='commencer') {
    const a=await requireAgent(i,i.options.getString('matricule')); if(!a)return;
    if(a.userId!==i.user.id && !(await canManage(i.member)))return respond(i,'Ce matricule n’est pas lié à votre compte Discord. Demandez à la direction de le lier avec /agent modifier ou /agent ajouter.');
    const active=await prisma.serviceShift.findFirst({where:{userId:i.user.id,endedAt:null}}); if(active)return respond(i,`Vous êtes déjà en service (matricule ${active.badge}).`);
    const shift=await prisma.serviceShift.create({data:{userId:i.user.id,badge:a.badge}}); await audit(i.user.id,'SERVICE_DEBUTE','service',shift.id,a.badge); return respond(i,`Service commencé pour ${a.badge} à ${shift.startedAt.toLocaleTimeString('fr-FR')}.`);
  }
  if(action==='terminer') { const s=await prisma.serviceShift.findFirst({where:{userId:i.user.id,endedAt:null}}); if(!s)return respond(i,'Aucun service en cours pour votre compte.'); const end=new Date(),minutes=Math.max(1,Math.floor((end-s.startedAt)/60000)); await prisma.serviceShift.update({where:{id:s.id},data:{endedAt:end,minutes}}); await audit(i.user.id,'SERVICE_TERMINE','service',s.id,`${minutes} minutes • ${s.badge}`); return respond(i,`Service terminé • ${Math.floor(minutes/60)} h ${minutes%60} min (${s.badge}).`); }
  if(!(await canUse(i.member)))return ensureAccess(i,'supervisors'); const days=i.options.getInteger('jours')||30; const since=new Date(Date.now()-days*86400000); const list=await prisma.serviceShift.findMany({where:{userId:i.user.id,startedAt:{gte:since}},orderBy:{startedAt:'desc'},take:20}); const total=list.reduce((n,s)=>n+(s.minutes||Math.floor(((s.endedAt||new Date())-s.startedAt)/60000)),0); return i.reply({flags:MessageFlags.Ephemeral,embeds:[embed(`Historique de service • ${days} jours`,`**Total :** ${Math.floor(total/60)} h ${total%60} min\n${list.map(s=>`${s.startedAt.toLocaleString('fr-FR')} • ${s.badge} • ${s.minutes==null?'En cours':`${Math.floor(s.minutes/60)} h ${s.minutes%60} min`}`).join('\n')||'Aucun service enregistré.'}`)]});
}

async function warrants(i, action) {
  if(action==='demander') { if(!(await canUse(i.member)))return ensureAccess(i,'supervisors'); const destination=await setting('logChannelId'), direction=await setting('directionRoleId'); const ch=destination&&await i.guild.channels.fetch(destination).catch(()=>null); if(!isTextChannel(ch)||!direction)return respond(i,'Configurez le salon de logs et le rôle Direction avec /fib setup avant de demander un mandat.'); const w=await prisma.warrant.create({data:{requester:i.user.id,suspect:i.options.getString('suspect'),reason:i.options.getString('motif')}}); await ch.send({content:`<@&${direction}>`,allowedMentions:{roles:[direction]},embeds:[embed(`Demande de mandat RP #${w.id}`,`**Demandeur :** <@${w.requester}>\n**Suspect RP :** ${w.suspect}\n**Motif :** ${w.reason}\n**État :** EN ATTENTE`)],components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`warrant:approve:${w.id}`).setLabel('Approuver').setStyle(ButtonStyle.Success).setEmoji('✅'),new ButtonBuilder().setCustomId(`warrant:reject:${w.id}`).setLabel('Refuser').setStyle(ButtonStyle.Danger).setEmoji('❌'))]}); await logChannel(i.guild,{actorId:i.user.id,name:'MANDAT_DEMANDE',entity:'mandat',id:w.id},`${w.suspect} • ${w.reason}`); return respond(i,`Demande de mandat RP #${w.id} enregistrée et transmise à la direction dans ${ch}.`); }
  if(action==='liste') { if(!(await canManage(i.member)))return ensureAccess(i,'supervisors'); const list=await prisma.warrant.findMany({orderBy:{createdAt:'desc'},take:20}); return i.reply({flags:MessageFlags.Ephemeral,embeds:[embed('Mandats RP',list.map(w=>`**#${w.id}** • ${w.suspect} • ${w.status} • <@${w.requester}>`).join('\n')||'Aucune demande.') ]}); }
  if(!(await canManage(i.member)))return ensureAccess(i,'supervisors'); const w=await prisma.warrant.findUnique({where:{id:i.options.getInteger('numero')}}); if(!w)return respond(i,'Demande introuvable.'); return i.reply({flags:MessageFlags.Ephemeral,embeds:[embed(`Mandat RP #${w.id}`,`**Demandeur :** <@${w.requester}>\n**Suspect :** ${w.suspect}\n**Motif :** ${w.reason}\n**Décision :** ${w.status}\n**Motif décision :** ${w.decision||'—'}`)]});
}

async function button(i) {
  const id=i.customId;
  const attendance=id.match(/^dispatch:(present|absent|late):(\d{4}-\d{2}-\d{2})$/);
  if(attendance){
    const [,value,day]=attendance;
    const agents=await setting('agentsRoleId'); if(agents&&!memberHasRole(i.member,agents))return respond(i,'Le pointage est réservé aux agents FIB.');
    const status={present:'PRESENT',absent:'ABSENT',late:'LATE'}[value];
    await prisma.dispatchAttendance.upsert({where:{day_userId:{day,userId:i.user.id}},create:{day,userId:i.user.id,status},update:{status}});
    const label={PRESENT:'✅ présent',ABSENT:'❌ absent',LATE:'⌛ en retard'}[status];
    const updated=await dispatchEmbed(`DISPATCH FIB • ${day}`,day,`Pointage enregistré : **${label}**\nLe dispatch débute à **20 h 30**.`);
    await i.message.edit({embeds:[updated]}).catch(()=>{});
    return respond(i,`Votre statut est enregistré : ${label}.`);
  }
  if(id==='ticket:create') {
    const open=await prisma.recruitmentTicket.findFirst({where:{applicantId:i.user.id,status:'OUVERT'}});
    if(open)return respond(i,`Vous avez déjà un ticket ouvert : <#${open.channelId}>.`);
    const reservationId=`ticket-${i.user.id}`;
    const prior=await prisma.interactionDraft.findUnique({where:{id:reservationId}});
    if(prior && Date.now()-prior.createdAt.getTime()<10*60_000)return respond(i,'La création de votre ticket est déjà en cours. Réessayez dans quelques secondes.');
    if(prior)await prisma.interactionDraft.delete({where:{id:reservationId}}).catch(()=>{});
    try{await prisma.interactionDraft.create({data:{id:reservationId,userId:i.user.id,kind:'ticket-reservation',payload:'{}'}});}catch(e){if(e.code==='P2002')return respond(i,'La création de votre ticket est déjà en cours. Réessayez dans quelques secondes.');throw e;}
    const category=await setting('ticketCategoryId') || process.env.TICKET_CATEGORY_ID;
    const guild=i.guild, recruiter=await setting('recruitersRoleId') || process.env.TICKET_RECRUITER_ROLE_ID, direction=await setting('directionRoleId') || process.env.TICKET_DIRECTION_ROLE_ID;
    if(!category){await prisma.interactionDraft.delete({where:{id:reservationId}});return respond(i,'Le recrutement n’est pas encore configuré.');}
    let channel;
    try{
      channel=await guild.channels.create({name:`candidature-${i.user.username}`.toLowerCase().replace(/[^a-z0-9-]/g,'-').slice(0,90),type:ChannelType.GuildText,parent:category,permissionOverwrites:[{id:guild.roles.everyone.id,deny:[PermissionFlagsBits.ViewChannel]},{id:i.user.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.AttachFiles]},{id:client.user.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.ManageChannels]},...(recruiter?[{id:recruiter,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory]}]:[]),...(direction&&direction!==recruiter?[{id:direction,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory]}]:[])]});
      await prisma.recruitmentTicket.create({data:{channelId:channel.id,applicantId:i.user.id}});
      await channel.send({content:`<@${i.user.id}>${recruiter?` <@&${recruiter}>`:''}`,allowedMentions:{users:[i.user.id],roles:recruiter?[recruiter]:[]},embeds:[embed('Ticket de candidature ouvert','Bienvenue. Cliquez sur **Remplir le formulaire** pour transmettre votre candidature. Un recruteur vous répondra dans ce salon.')],components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('application:start').setLabel('Remplir le formulaire').setEmoji('📝').setStyle(ButtonStyle.Primary),new ButtonBuilder().setCustomId('ticket:close').setLabel('Fermer le ticket').setEmoji('🔒').setStyle(ButtonStyle.Secondary))]});
      await logChannel(guild,{actorId:i.user.id,name:'TICKET_CREE',entity:'ticket',id:channel.id},`Candidature privée ouverte par <@${i.user.id}>.`); return respond(i,`Votre ticket privé est ouvert : ${channel}.`);
    }catch(error){if(channel)await channel.delete('Échec de création du ticket candidature').catch(()=>{});throw error;}
    finally{await prisma.interactionDraft.delete({where:{id:reservationId}}).catch(()=>{});}
  }
  if(id==='ticket:close') {
    const ticket=await prisma.recruitmentTicket.findUnique({where:{channelId:i.channelId}}); if(!ticket||ticket.status!=='OUVERT')return respond(i,'Ce ticket est déjà fermé ou invalide.');
    const authorized=ticket.applicantId===i.user.id || await canManage(i.member,'recruiters'); if(!authorized)return respond(i,'Seul le candidat, un recruteur ou la direction peut fermer ce ticket.');
    await prisma.recruitmentTicket.update({where:{id:ticket.id},data:{status:'FERME',closedAt:new Date()}}); await i.channel.permissionOverwrites.edit(ticket.applicantId,{SendMessages:false}).catch(()=>{}); await i.channel.send({embeds:[embed('Ticket fermé',`Fermé par <@${i.user.id}>. Les recruteurs conservent l’accès au dossier.`)]}); await logChannel(i.guild,{actorId:i.user.id,name:'TICKET_FERME',entity:'ticket',id:ticket.id},ticket.channelId); return respond(i,'Ticket fermé.',true);
  }
  if(id==='application:start') {
    const t=await prisma.recruitmentTicket.findUnique({where:{channelId:i.channelId}}); if(!t||t.applicantId!==i.user.id||t.status!=='OUVERT')return respond(i,'Seul le candidat peut remplir le formulaire dans un ticket ouvert.');
    const m=new ModalBuilder().setCustomId('application:step1').setTitle('Candidature FIB • 1/2'); field(m,'rpName','Nom et prénom RP'); field(m,'rpAge','Âge RP'); field(m,'discordId','Identifiant Discord'); field(m,'experience','Expérience RP',TextInputStyle.Paragraph); return i.showModal(m);
  }
  const match=id.match(/^(app|warrant):(accept|reject|interview|approve):([0-9]+)$/); if(!match)return;
  const [,kind,decision,n]=match, recordId=Number(n);
  if(kind==='app') {
    if(!(await canManage(i.member,'recruiters')))return respond(i,'Action réservée aux recruteurs et à la direction.');
    const app=await prisma.application.findUnique({where:{id:recordId}}); if(!app)return respond(i,'Candidature introuvable.');
    if(!['EN_ATTENTE','CONVOCATION'].includes(app.status))return respond(i,`Cette candidature est déjà traitée (${app.status}).`);
    const states={accept:'ACCEPTEE',reject:'REFUSEE',interview:'CONVOCATION'}; const status=states[decision];
    const updated=await prisma.application.update({where:{id:app.id},data:{status,reviewerId:i.user.id,decidedAt:new Date()}});
    const dmText={accept:'Votre candidature au FIB de Mirano RP a été acceptée. Un membre de la direction vous contactera pour la suite.',reject:'Votre candidature au FIB de Mirano RP n’a pas été retenue. Merci de votre intérêt.',interview:'Le FIB de Mirano RP souhaite vous convoquer à un entretien. Merci de répondre à ce message afin de convenir d’un horaire.'}[decision];
    await client.users.send(app.applicantId,{embeds:[embed(`Candidature #${app.id} • ${status}`,dmText)]}).catch(()=>{});
    if(decision==='interview') await i.update({embeds:[applicationEmbed(updated)],components:[applicationButtons(app.id)]});
    else await i.update({embeds:[applicationEmbed(updated)],components:[applicationButtons(app.id,true)]});
    await logChannel(i.guild,{actorId:i.user.id,name:`CANDIDATURE_${status}`,entity:'candidature',id:app.id},`Candidat <@${app.applicantId}> • décision de <@${i.user.id}>`); return;
  }
  if(!(await canManage(i.member,'direction')))return respond(i,'Seule la direction peut statuer sur les mandats.');
  const w=await prisma.warrant.findUnique({where:{id:recordId}}); if(!w)return respond(i,'Demande de mandat introuvable.'); if(w.status!=='EN_ATTENTE')return respond(i,`Demande déjà traitée (${w.status}).`);
  const status=decision==='approve'?'APPROUVE':'REFUSE'; const updated=await prisma.warrant.update({where:{id:w.id},data:{status,reviewerId:i.user.id,decision:`${status} par ${i.user.tag}`,decidedAt:new Date()}});
  await i.update({embeds:[embed(`Demande de mandat RP #${updated.id}`,`**Demandeur :** <@${updated.requester}>\n**Suspect RP :** ${updated.suspect}\n**Motif :** ${updated.reason}\n**Décision :** ${updated.status} par <@${i.user.id}>`)],components:[]}); await client.users.send(w.requester,{embeds:[embed(`Mandat RP #${w.id} • ${status}`,`Votre demande concernant **${w.suspect}** a été ${status==='APPROUVE'?'approuvée':'refusée'} par la direction.`)]}).catch(()=>{}); await logChannel(i.guild,{actorId:i.user.id,name:`MANDAT_${status}`,entity:'mandat',id:w.id},`${w.suspect} • ${status}`);
}

async function modal(i) {
  const cid=i.customId;
  if(cid==='application:step1') {
    const ticket=await prisma.recruitmentTicket.findUnique({where:{channelId:i.channelId}}); if(!ticket||ticket.applicantId!==i.user.id||ticket.status!=='OUVERT')return respond(i,'Ticket invalide ou fermé.');
    const payload={rpName:i.fields.getTextInputValue('rpName'),rpAge:i.fields.getTextInputValue('rpAge'),discordId:i.fields.getTextInputValue('discordId'),experience:i.fields.getTextInputValue('experience')}; await prisma.interactionDraft.upsert({where:{id:`app-${i.user.id}`},create:{id:`app-${i.user.id}`,userId:i.user.id,kind:'application',payload:JSON.stringify(payload)},update:{payload:JSON.stringify(payload),createdAt:new Date()}});
    const m=new ModalBuilder().setCustomId('application:step2').setTitle('Candidature FIB • 2/2'); field(m,'organizations','Anciennes organisations RP',TextInputStyle.Paragraph,false); field(m,'motivations','Motivations',TextInputStyle.Paragraph); field(m,'availability','Disponibilités'); field(m,'presentation','Présentation personnelle',TextInputStyle.Paragraph); return i.showModal(m);
  }
  if(cid==='application:step2') {
    const draft=await prisma.interactionDraft.findUnique({where:{id:`app-${i.user.id}`}}); const ticket=await prisma.recruitmentTicket.findUnique({where:{channelId:i.channelId}}); if(!draft||!ticket||ticket.applicantId!==i.user.id||ticket.status!=='OUVERT')return respond(i,'Formulaire expiré ou ticket fermé. Recommencez le formulaire.');
    const base=JSON.parse(draft.payload); const app=await prisma.application.create({data:{ticketId:ticket.id,applicantId:i.user.id,...base,organizations:i.fields.getTextInputValue('organizations')||'Aucune indiquée',motivations:i.fields.getTextInputValue('motivations'),availability:i.fields.getTextInputValue('availability'),presentation:i.fields.getTextInputValue('presentation')}}); await prisma.interactionDraft.delete({where:{id:draft.id}}).catch(()=>{});
    const recruiter=await setting('recruitersRoleId'); await i.channel.send({content:recruiter?`<@&${recruiter}>`:'',allowedMentions:{roles:recruiter?[recruiter]:[]},embeds:[applicationEmbed(app)],components:[applicationButtons(app.id)]}); await logChannel(i.guild,{actorId:i.user.id,name:'CANDIDATURE_DEPOSEE',entity:'candidature',id:app.id},`Candidature #${app.id} déposée dans ${ticket.channelId}.`); return respond(i,`Candidature #${app.id} transmise aux recruteurs. Merci !`);
  }
  if(cid==='report:step1') {
    if(!(await canUse(i.member)))return respond(i,'Rôle FIB requis.'); const payload={agent:i.fields.getTextInputValue('agent'),badge:i.fields.getTextInputValue('badge'),occurredAt:i.fields.getTextInputValue('occurredAt'),location:i.fields.getTextInputValue('location'),involved:i.fields.getTextInputValue('involved')||'Aucune indiquée'}; await prisma.interactionDraft.upsert({where:{id:`report-${i.user.id}`},create:{id:`report-${i.user.id}`,userId:i.user.id,kind:'report',payload:JSON.stringify(payload)},update:{payload:JSON.stringify(payload),createdAt:new Date()}});
    const m=new ModalBuilder().setCustomId('report:step2').setTitle('Rapport d’intervention • 2/2'); field(m,'description','Description des faits',TextInputStyle.Paragraph); field(m,'result','Résultat de l’intervention',TextInputStyle.Paragraph); field(m,'witnesses','Agents présents',TextInputStyle.Paragraph); return i.showModal(m);
  }
  if(cid==='report:step2') {
    const d=await prisma.interactionDraft.findUnique({where:{id:`report-${i.user.id}`}}); if(!d)return respond(i,'Formulaire expiré. Recommencez le rapport.'); const p=JSON.parse(d.payload); const r=await prisma.interventionReport.create({data:{...p,description:i.fields.getTextInputValue('description'),result:i.fields.getTextInputValue('result'),witnesses:i.fields.getTextInputValue('witnesses')}}); await prisma.interactionDraft.delete({where:{id:d.id}}).catch(()=>{}); await logChannel(i.guild,{actorId:i.user.id,name:'RAPPORT_CREE',entity:'rapport',id:r.id},`Rapport #${r.id} • ${r.agent} ${r.badge} • ${r.occurredAt} • ${r.location}\n${r.description}\nRésultat : ${r.result}`); return respond(i,`Rapport #${r.id} enregistré et archivé.`);
  }
}

process.on('unhandledRejection', error => console.error('Promesse non traitée:', error));
process.on('SIGINT', async () => { console.log('Arrêt demandé.'); await prisma.$disconnect(); client.destroy(); process.exit(0); });
process.on('SIGTERM', async () => { await prisma.$disconnect(); client.destroy(); process.exit(0); });
client.login(process.env.DISCORD_TOKEN);
