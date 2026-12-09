const { SlashCommandBuilder } = require('discord.js');

const text = (b, name, description, required = true) => b.addStringOption(o => o.setName(name).setDescription(description).setRequired(required));
const user = (b, name, description, required = true) => b.addUserOption(o => o.setName(name).setDescription(description).setRequired(required));
const integer = (b, name, description, required = true) => b.addIntegerOption(o => o.setName(name).setDescription(description).setRequired(required));
const sub = (b, name, description, setup = () => {}) => b.addSubcommand(s => { s.setName(name).setDescription(description); setup(s); return s; });

const commands = [
  new SlashCommandBuilder().setName('dispatch').setDescription('Gérer les annonces de dispatch')
    .addSubcommand(s => s.setName('config').setDescription('Configurer le salon et le rôle').addChannelOption(o=>o.setName('salon').setDescription('Salon des annonces').setRequired(true)).addRoleOption(o=>o.setName('role').setDescription('Rôle Agents FIB à mentionner').setRequired(true)))
    .addSubcommand(s=>s.setName('annoncer').setDescription('Annoncer le dispatch du jour'))
    .addSubcommand(s=>s.setName('test').setDescription('Envoyer une annonce de test'))
    .addSubcommand(s=>s.setName('pause').setDescription('Suspendre les annonces automatiques'))
    .addSubcommand(s=>s.setName('reprendre').setDescription('Reprendre les annonces automatiques')),
  new SlashCommandBuilder().setName('recrutement').setDescription('Gérer les candidatures FIB')
    .addSubcommand(s=>s.setName('config').setDescription('Configurer les salons et rôles de recrutement').addChannelOption(o=>o.setName('salon').setDescription('Salon du panneau candidature').setRequired(true)).addChannelOption(o=>o.setName('categorie').setDescription('Catégorie des tickets privés').setRequired(true)).addRoleOption(o=>o.setName('recruteurs').setDescription('Rôle recruteurs').setRequired(true)).addRoleOption(o=>o.setName('direction').setDescription('Rôle direction').setRequired(true)))
    .addSubcommand(s=>s.setName('panneau').setDescription('Publier le panneau de candidature')),
  new SlashCommandBuilder().setName('agent').setDescription('Gestion du personnel FIB')
    .addSubcommand(s=>s.setName('ajouter').setDescription('Ajouter un agent').addStringOption(o=>o.setName('nom_rp').setDescription('Nom et prénom RP').setRequired(true)).addStringOption(o=>o.setName('matricule').setDescription('Matricule unique').setRequired(true)).addStringOption(o=>o.setName('grade').setDescription('Grade').setRequired(true).addChoices(...['Director','Deputy Director','Assistant Director','SAC','ASAC','Supervisory Special Agent','Senior Special Agent','Special Agent','Junior Special Agent','Trainee'].map(x=>({name:x,value:x})))).addUserOption(o=>o.setName('discord').setDescription('Compte Discord de l’agent').setRequired(false)))
    .addSubcommand(s=>s.setName('retirer').setDescription('Désactiver un agent').addStringOption(o=>o.setName('matricule').setDescription('Matricule').setRequired(true)).addStringOption(o=>o.setName('motif').setDescription('Motif').setRequired(true)))
    .addSubcommand(s=>s.setName('consulter').setDescription('Consulter un agent et son historique').addStringOption(o=>o.setName('matricule').setDescription('Matricule').setRequired(true)))
    .addSubcommand(s=>s.setName('modifier').setDescription('Modifier le dossier et lier un compte Discord').addStringOption(o=>o.setName('matricule').setDescription('Matricule').setRequired(true)).addStringOption(o=>o.setName('nom_rp').setDescription('Nouveau nom RP').setRequired(false)).addStringOption(o=>o.setName('grade').setDescription('Nouveau grade').setRequired(false)).addStringOption(o=>o.setName('statut').setDescription('ACTIF, SUSPENDU ou INACTIF').setRequired(false)).addUserOption(o=>o.setName('discord').setDescription('Compte Discord lié').setRequired(false)))
    .addSubcommand(s=>s.setName('promouvoir').setDescription('Promouvoir un agent et historiser').addStringOption(o=>o.setName('matricule').setDescription('Matricule').setRequired(true)).addStringOption(o=>o.setName('grade').setDescription('Nouveau grade').setRequired(true).addChoices(...['Director','Deputy Director','Assistant Director','SAC','ASAC','Supervisory Special Agent','Senior Special Agent','Special Agent','Junior Special Agent','Trainee'].map(x=>({name:x,value:x})))).addStringOption(o=>o.setName('motif').setDescription('Motif de promotion').setRequired(true)))
    .addSubcommand(s=>s.setName('sanctionner').setDescription('Ajouter une mention disciplinaire').addStringOption(o=>o.setName('matricule').setDescription('Matricule').setRequired(true)).addStringOption(o=>o.setName('action').setDescription('Avertissement, suspension…').setRequired(true)).addStringOption(o=>o.setName('motif').setDescription('Motif détaillé').setRequired(true)))
    .addSubcommand(s=>s.setName('liste').setDescription('Lister les agents actifs')),
  new SlashCommandBuilder().setName('dossier').setDescription('Enquêtes et opérations FIB')
    .addSubcommand(s=>s.setName('creer').setDescription('Créer une enquête').addStringOption(o=>o.setName('nom').setDescription('Nom de l’enquête').setRequired(true)).addStringOption(o=>o.setName('responsable').setDescription('Responsable (matricule)').setRequired(true)).addStringOption(o=>o.setName('suspects').setDescription('Suspects RP').setRequired(false)).addStringOption(o=>o.setName('participants').setDescription('Matricules participants').setRequired(false)))
    .addSubcommand(s=>s.setName('modifier').setDescription('Mettre à jour une enquête').addIntegerOption(o=>o.setName('numero').setDescription('Numéro de dossier').setRequired(true)).addStringOption(o=>o.setName('information').setDescription('Nouvelle information / preuve').setRequired(false)).addStringOption(o=>o.setName('chronologie').setDescription('Événement chronologique').setRequired(false)).addStringOption(o=>o.setName('suspects').setDescription('Liste des suspects').setRequired(false)).addStringOption(o=>o.setName('participants').setDescription('Agents participants').setRequired(false)))
    .addSubcommand(s=>s.setName('consulter').setDescription('Consulter une enquête').addIntegerOption(o=>o.setName('numero').setDescription('Numéro de dossier').setRequired(true)))
    .addSubcommand(s=>s.setName('cloturer').setDescription('Clôturer une enquête').addIntegerOption(o=>o.setName('numero').setDescription('Numéro de dossier').setRequired(true)).addStringOption(o=>o.setName('rapport').setDescription('Rapport final').setRequired(true)))
    .addSubcommand(s=>s.setName('liste').setDescription('Lister les enquêtes'))
    .addSubcommand(s=>s.setName('operation_creer').setDescription('Planifier une opération').addStringOption(o=>o.setName('nom').setDescription('Nom de l’opération').setRequired(true)).addStringOption(o=>o.setName('responsable').setDescription('Matricule responsable').setRequired(true)).addStringOption(o=>o.setName('date').setDescription('Date et heure').setRequired(true)).addStringOption(o=>o.setName('lieu').setDescription('Lieu').setRequired(true)).addStringOption(o=>o.setName('description').setDescription('Description').setRequired(true)).addStringOption(o=>o.setName('participants').setDescription('Matricules participants').setRequired(false)))
    .addSubcommand(s=>s.setName('operation_modifier').setDescription('Modifier ou clôturer une opération').addIntegerOption(o=>o.setName('numero').setDescription('Numéro').setRequired(true)).addStringOption(o=>o.setName('statut').setDescription('PLANIFIEE, EN_COURS, ANNULEE ou CLOTUREE').setRequired(false)).addStringOption(o=>o.setName('description').setDescription('Description mise à jour').setRequired(false)).addStringOption(o=>o.setName('participants').setDescription('Participants mis à jour').setRequired(false)))
    .addSubcommand(s=>s.setName('operation_consulter').setDescription('Consulter une opération').addIntegerOption(o=>o.setName('numero').setDescription('Numéro').setRequired(true)))
    .addSubcommand(s=>s.setName('operation_liste').setDescription('Lister les opérations')),
  new SlashCommandBuilder().setName('rapport').setDescription('Rapports d’intervention')
    .addSubcommand(s=>s.setName('creer').setDescription('Ouvrir le formulaire de rapport'))
    .addSubcommand(s=>s.setName('consulter').setDescription('Consulter un rapport').addIntegerOption(o=>o.setName('numero').setDescription('Numéro du rapport').setRequired(true)))
    .addSubcommand(s=>s.setName('liste').setDescription('Lister les derniers rapports')),
  new SlashCommandBuilder().setName('service').setDescription('Suivi des heures de service')
    .addSubcommand(s=>s.setName('commencer').setDescription('Commencer son service').addStringOption(o=>o.setName('matricule').setDescription('Votre matricule').setRequired(true)))
    .addSubcommand(s=>s.setName('terminer').setDescription('Terminer son service'))
    .addSubcommand(s=>s.setName('statut').setDescription('Voir les agents actuellement en service'))
    .addSubcommand(s=>s.setName('historique').setDescription('Consulter son historique').addIntegerOption(o=>o.setName('jours').setDescription('Période en jours (défaut 30)').setMinValue(1).setMaxValue(365).setRequired(false))),
  new SlashCommandBuilder().setName('mandat').setDescription('Demandes de mandats RP')
    .addSubcommand(s=>s.setName('demander').setDescription('Soumettre une demande').addStringOption(o=>o.setName('suspect').setDescription('Suspect RP').setRequired(true)).addStringOption(o=>o.setName('motif').setDescription('Motif et faits à l’appui').setRequired(true)))
    .addSubcommand(s=>s.setName('liste').setDescription('Lister les demandes'))
    .addSubcommand(s=>s.setName('consulter').setDescription('Consulter une demande de mandat').addIntegerOption(o=>o.setName('numero').setDescription('Numéro').setRequired(true))),
  new SlashCommandBuilder().setName('fib').setDescription('Configuration et aide du bot FIB')
    .addSubcommand(s=>s.setName('setup').setDescription('Initialiser les rôles FIB et le salon de logs').addRoleOption(o=>o.setName('agents').setDescription('Rôle agents').setRequired(true)).addRoleOption(o=>o.setName('recruteurs').setDescription('Rôle recruteurs').setRequired(true)).addRoleOption(o=>o.setName('superviseurs').setDescription('Rôle superviseurs').setRequired(true)).addRoleOption(o=>o.setName('direction').setDescription('Rôle direction').setRequired(true)).addChannelOption(o=>o.setName('logs').setDescription('Salon de logs (facultatif)').setRequired(false)))
    .addSubcommand(s=>s.setName('config').setDescription('Consulter la configuration'))
    .addSubcommand(s=>s.setName('help').setDescription('Afficher le guide des commandes')),
].map(c=>c.toJSON());

module.exports = { commands };
