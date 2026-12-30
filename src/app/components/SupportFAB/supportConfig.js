import { CALICO_WHATSAPP_LABEL, CALICO_WHATSAPP_NUMBER } from "@/shared/config/support";

export { buildWhatsAppLink } from "@/shared/config/support";

/**
 * Support FAB configuration.
 *
 * Replace placeholder values below with the production endpoints, links, and
 * contact details. Empty / falsy entries are automatically hidden in the UI,
 * so it is safe to leave a channel blank if it isn't ready yet.
 */
export const SUPPORT_CONFIG = {
  contact: {
    // TODO: replace with the support inbox.
    email: "calico-tutorias@gmail.com",

    whatsappNumber: CALICO_WHATSAPP_NUMBER,
    whatsappLabel: CALICO_WHATSAPP_LABEL,

    // TODO: replace with the Discord invite or community link.
    discordUrl: "",
  },

  // TODO: replace with the Google Forms / Microsoft Forms / Tally bug report URL.
  bugReportUrl: "https://docs.google.com/forms/d/e/1FAIpQLSfze4IPZgAgv5_QVnyUiz7qERc5fT9_7kuCbklviToSULObPA/viewform?usp=publish-editor",

  // TODO: replace with the FAQ / docs URL or an internal route. Leave empty to
  // hide the FAQ entry from the menu.
  faqUrl: "",
};

export const buildMailtoLink = (email, subject = "", body = "") => {
  if (!email) return "";
  const params = [];
  if (subject) params.push(`subject=${encodeURIComponent(subject)}`);
  if (body) params.push(`body=${encodeURIComponent(body)}`);
  const query = params.length ? `?${params.join("&")}` : "";
  return `mailto:${email}${query}`;
};
