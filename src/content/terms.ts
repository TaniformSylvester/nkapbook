// The terms of service, in English and French. Pidgin readers see the English version.
// Keep this in line with what the app really does (see src/lib/subscription.ts for the trial and
// grace periods) and change UPDATED when you edit it.
import { GRACE_DAYS } from "@/lib/subscription";
import { OPERATOR, OPERATOR_RCCM, SITE, SUPPORT_EMAIL } from "@/lib/site";
import type { Policy } from "./privacy";

export const UPDATED = "2026-12-09";

const en: Policy = {
  title: "Terms of service",
  updated: "Last updated:",
  intro: [
    `These terms are the agreement between your group and ${OPERATOR}, a business registered in Bamenda, Cameroon (RCCM ${OPERATOR_RCCM}), which runs NkapBook (“we”). By creating a group or signing in as an official, you accept them on behalf of yourself and your group. Members who only open their private link don’t need to accept anything.`,
  ],
  sections: [
    {
      h: "What NkapBook is",
      p: [
        "NkapBook is a record book for njangi, tontine and other savings groups. It records contributions, turns and payouts, attendance, fines, loans between members, collections for events and meeting notes, and shows each member their own record.",
        "NkapBook only keeps records. We never hold, receive, move, lend or invest your group’s money, and we are not a bank, a mobile money service or a lender. Money always passes between members and the group’s officials, by cash, mobile money or bank, outside NkapBook.",
      ],
    },
    {
      h: "Your group’s responsibilities",
      ul: [
        "The officials (president, secretary, treasurer) decide what is recorded and are responsible for entering it correctly. NkapBook calculates totals, balances and dates from what is entered.",
        "Your group’s rules, and any dispute between members about money, are for your group to settle. NkapBook’s records can help, but we don’t take part in disputes or guarantee that any member will pay.",
        "Only add people who belong to your group, and tell them that NkapBook keeps the group’s records (see the privacy policy).",
        "Officials must be 18 or older and keep their phone and sign-in codes to themselves.",
      ],
    },
    {
      h: "Fair use",
      p: ["Don’t use NkapBook to break the law, to deceive members, to collect money from the public, or to try to reach other groups’ records or overload the service. We may suspend an account that does, and we will tell the group’s officials why."],
    },
    {
      h: "Trial and subscription",
      ul: [
        "Every new group gets a free trial. Some groups have a free or pilot plan; their page in the app says so.",
        `After the trial, the subscription is paid per group (not per member), for one or more months at a time. The current prices are shown on ${SITE} and on the group’s Settings page. We tell officials at least 30 days before a price changes, and a change never affects months already paid.`,
        "You pay us directly by MTN MoMo, Orange Money or card, never through the Google Play or Apple app stores. There is no automatic renewal: nothing is charged unless your group chooses to pay.",
        `If the subscription ends, your group can still open meetings for ${GRACE_DAYS} days. After that, new meetings are paused until you renew. Your records are never deleted for not paying: officials can still read and export everything, and members keep their private links.`,
        "Payments are not refunded for months already started. If we close NkapBook or stop serving your group for a reason that isn’t your fault, we refund the full months you paid for and did not use.",
      ],
    },
    {
      h: "Your records",
      p: [
        "Your group’s records belong to your group. We only use them to run NkapBook for you, as the privacy policy explains. Officials can export them at any time, and the president can ask us to delete the group.",
      ],
    },
    {
      h: "Availability",
      p: [
        "We work to keep NkapBook available and your records safe, and meetings can be recorded without network. But the service may sometimes be unavailable, for example during maintenance or problems with our providers. Keep an export of important records.",
      ],
    },
    {
      h: "Responsibility",
      p: [
        "NkapBook is provided as it is. As far as the law allows, we are not responsible for losses caused by wrong entries, by decisions your group takes using the records, by members who don’t pay, or by money handled outside NkapBook. If we are responsible for a loss, our total responsibility is limited to what your group paid us in the 12 months before it. Nothing in these terms removes rights you have under consumer law where you live.",
      ],
    },
    {
      h: "Ending",
      p: [
        "Your group can stop using NkapBook at any time; simply don’t renew, or ask us to delete the group. We may end the service for a group that breaks these terms, after telling its officials and giving them time to export their records, except in serious cases of abuse.",
      ],
    },
    {
      h: "Changes to these terms",
      p: ["If we change these terms, we update the date at the top. If the change is important, we tell officials (in the app, by WhatsApp or by email) at least 30 days before it applies."],
    },
    {
      h: "Law",
      p: ["These terms are governed by the laws of Cameroon, including the OHADA Uniform Acts. We will always try to settle a disagreement with you directly first; if that fails, the courts of Bamenda have jurisdiction, without affecting your right to use the courts where you live if your local law gives you that right."],
    },
    {
      h: "Contact",
      p: [`${OPERATOR}, Bamenda, Cameroon. Email: ${SUPPORT_EMAIL}.`],
    },
  ],
};

const fr: Policy = {
  title: "Conditions d’utilisation",
  updated: "Dernière mise à jour :",
  intro: [
    `Ces conditions forment l’accord entre votre groupe et ${OPERATOR}, entreprise immatriculée à Bamenda, Cameroun (RCCM ${OPERATOR_RCCM}), qui exploite NkapBook (« nous »). En créant un groupe ou en vous connectant comme responsable, vous les acceptez pour vous-même et pour votre groupe. Les membres qui ouvrent seulement leur lien privé n’ont rien à accepter.`,
  ],
  sections: [
    {
      h: "Ce qu’est NkapBook",
      p: [
        "NkapBook est un registre pour les njangis, tontines et autres groupes d’épargne. Il enregistre les cotisations, les tours et versements, les présences, les amendes, les prêts entre membres, les collectes pour les événements et les comptes rendus, et montre à chaque membre son propre compte.",
        "NkapBook ne fait que tenir les registres. Nous ne détenons, ne recevons, ne transférons, ne prêtons ni ne plaçons jamais l’argent de votre groupe, et nous ne sommes ni une banque, ni un service de mobile money, ni un prêteur. L’argent passe toujours entre les membres et les responsables du groupe, en espèces, par mobile money ou par banque, en dehors de NkapBook.",
      ],
    },
    {
      h: "Les responsabilités de votre groupe",
      ul: [
        "Les responsables (président, secrétaire, trésorier) décident de ce qui est enregistré et doivent le saisir correctement. NkapBook calcule les totaux, soldes et dates à partir de ce qui est saisi.",
        "Les règles de votre groupe, et tout désaccord entre membres sur l’argent, relèvent de votre groupe. Les registres de NkapBook peuvent aider, mais nous ne prenons pas part aux litiges et ne garantissons pas qu’un membre paiera.",
        "N’ajoutez que des personnes de votre groupe, et informez-les que NkapBook tient les registres du groupe (voir la politique de confidentialité).",
        "Les responsables doivent avoir 18 ans ou plus et garder pour eux leur téléphone et leurs codes de connexion.",
      ],
    },
    {
      h: "Bon usage",
      p: ["N’utilisez pas NkapBook pour enfreindre la loi, tromper des membres, collecter de l’argent auprès du public, ou tenter d’accéder aux registres d’autres groupes ou de surcharger le service. Nous pouvons suspendre un compte qui le fait, et nous en expliquerons la raison aux responsables du groupe."],
    },
    {
      h: "Essai et abonnement",
      ul: [
        "Chaque nouveau groupe bénéficie d’un essai gratuit. Certains groupes ont une formule gratuite ou pilote ; leur page dans l’application l’indique.",
        `Après l’essai, l’abonnement se paie par groupe (et non par membre), pour un ou plusieurs mois à la fois. Les prix en vigueur sont affichés sur ${SITE} et dans les Paramètres du groupe. Nous prévenons les responsables au moins 30 jours avant tout changement de prix, et un changement ne touche jamais les mois déjà payés.`,
        "Vous nous payez directement par MTN MoMo, Orange Money ou carte, jamais par Google Play ni l’App Store. Il n’y a pas de renouvellement automatique : rien n’est prélevé si votre groupe ne choisit pas de payer.",
        `Si l’abonnement prend fin, votre groupe peut encore ouvrir des réunions pendant ${GRACE_DAYS} jours. Ensuite, les nouvelles réunions sont suspendues jusqu’au renouvellement. Vos registres ne sont jamais supprimés pour non-paiement : les responsables peuvent toujours tout lire et exporter, et les membres gardent leurs liens privés.`,
        "Les mois déjà commencés ne sont pas remboursés. Si nous fermons NkapBook ou cessons de servir votre groupe pour une raison qui ne vous est pas imputable, nous remboursons les mois entiers payés et non utilisés.",
      ],
    },
    {
      h: "Vos registres",
      p: [
        "Les registres de votre groupe appartiennent à votre groupe. Nous ne les utilisons que pour faire fonctionner NkapBook pour vous, comme l’explique la politique de confidentialité. Les responsables peuvent les exporter à tout moment, et le président peut nous demander de supprimer le groupe.",
      ],
    },
    {
      h: "Disponibilité",
      p: [
        "Nous faisons en sorte que NkapBook reste disponible et que vos registres soient en sécurité, et les réunions peuvent être saisies sans réseau. Mais le service peut parfois être indisponible, par exemple pendant une maintenance ou en cas de problème chez nos prestataires. Gardez un export des registres importants.",
      ],
    },
    {
      h: "Responsabilité",
      p: [
        "NkapBook est fourni tel quel. Dans les limites permises par la loi, nous ne sommes pas responsables des pertes dues à des saisies erronées, aux décisions prises par votre groupe à partir des registres, aux membres qui ne paient pas, ou à l’argent manipulé en dehors de NkapBook. Si nous sommes responsables d’une perte, notre responsabilité totale est limitée à ce que votre groupe nous a payé au cours des 12 mois précédents. Rien dans ces conditions ne vous retire les droits que vous donne le droit de la consommation de votre pays.",
      ],
    },
    {
      h: "Fin du service",
      p: [
        "Votre groupe peut arrêter NkapBook à tout moment : il suffit de ne pas renouveler, ou de nous demander de supprimer le groupe. Nous pouvons mettre fin au service d’un groupe qui enfreint ces conditions, après en avoir informé ses responsables et leur avoir laissé le temps d’exporter leurs registres, sauf en cas d’abus grave.",
      ],
    },
    {
      h: "Modification des conditions",
      p: ["Si nous modifions ces conditions, nous mettons à jour la date en haut. Si le changement est important, nous prévenons les responsables (dans l’application, par WhatsApp ou par e-mail) au moins 30 jours avant qu’il s’applique."],
    },
    {
      h: "Droit applicable",
      p: ["Ces conditions sont régies par le droit camerounais, y compris les Actes uniformes OHADA. Nous chercherons toujours d’abord à régler un désaccord directement avec vous ; à défaut, les tribunaux de Bamenda sont compétents, sans préjudice de votre droit de saisir les tribunaux de votre pays si votre loi locale vous le permet."],
    },
    {
      h: "Contact",
      p: [`${OPERATOR}, Bamenda, Cameroun. E-mail : ${SUPPORT_EMAIL}.`],
    },
  ],
};

export const termsOfService = (lang: string): Policy => (lang === "fr" ? fr : en);
