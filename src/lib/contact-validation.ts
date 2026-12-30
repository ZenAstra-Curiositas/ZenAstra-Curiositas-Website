// Contact form rules, shared by the browser script (inline errors) and the unit tests.
// The server side (Formspree) applies its own checks; these only help people fix mistakes early.

export interface ContactValues {
  name: string;
  email: string;
  enquiry: string;
  message: string;
}
export type ContactErrors = Partial<Record<keyof ContactValues, string>>;

export const CONTACT_LIMITS = { name: 120, email: 254, messageMin: 10, messageMax: 4000 } as const;

// Deliberately simple: one "@", something either side, a dot in the domain, no spaces.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateContact(values: ContactValues, allowedEnquiries: readonly string[]): ContactErrors {
  const errors: ContactErrors = {};
  const name = values.name.trim();
  const email = values.email.trim();
  const message = values.message.trim();

  if (!name) errors.name = 'Enter your name.';
  else if (name.length > CONTACT_LIMITS.name) errors.name = `Use ${CONTACT_LIMITS.name} characters or fewer.`;

  if (!email) errors.email = 'Enter your email address, so that we can reply.';
  else if (email.length > CONTACT_LIMITS.email || !EMAIL.test(email))
    errors.email = 'Enter a valid email address, for example name@example.org.';

  if (!allowedEnquiries.includes(values.enquiry)) errors.enquiry = 'Choose the kind of enquiry you are making.';

  if (!message) errors.message = 'Write your message.';
  else if (message.length < CONTACT_LIMITS.messageMin)
    errors.message = `Write at least ${CONTACT_LIMITS.messageMin} characters.`;
  else if (message.length > CONTACT_LIMITS.messageMax)
    errors.message = `Use ${CONTACT_LIMITS.messageMax} characters or fewer.`;

  return errors;
}
