import { describe, expect, it } from 'vitest';
import { CONTACT_LIMITS, validateContact, type ContactValues } from '../../src/lib/contact-validation.ts';

const enquiries = ['general', 'collaboration', 'publication'] as const;
const valid: ContactValues = {
  name: 'A. Student',
  email: 'student@example.org',
  enquiry: 'general',
  message: 'I would like to know more about ZAC.',
};

describe('validateContact', () => {
  it('accepts a complete, valid message', () => {
    expect(validateContact(valid, enquiries)).toEqual({});
  });

  it('asks for every missing field', () => {
    const errors = validateContact({ name: '', email: '', enquiry: '', message: '' }, enquiries);
    expect(Object.keys(errors).sort()).toEqual(['email', 'enquiry', 'message', 'name']);
  });

  it('treats whitespace-only input as empty', () => {
    const errors = validateContact({ ...valid, name: '   ', message: '\n\t ' }, enquiries);
    expect(errors.name).toBeDefined();
    expect(errors.message).toBeDefined();
  });

  it.each(['plainaddress', 'a@b', 'a b@example.org', '@example.org', 'name@.org', 'name@example.'])(
    'rejects the malformed email %j',
    (email) => {
      expect(validateContact({ ...valid, email }, enquiries).email).toBeDefined();
    },
  );

  it.each(['name@example.org', 'first.last+tag@sub.example.co.uk'])('accepts the email %j', (email) => {
    expect(validateContact({ ...valid, email }, enquiries).email).toBeUndefined();
  });

  it('only accepts an enquiry type that the site offers', () => {
    expect(validateContact({ ...valid, enquiry: 'something-else' }, enquiries).enquiry).toBeDefined();
    expect(validateContact({ ...valid, enquiry: 'publication' }, enquiries).enquiry).toBeUndefined();
  });

  it('enforces the message length limits', () => {
    expect(validateContact({ ...valid, message: 'too short' }, enquiries).message).toContain(
      String(CONTACT_LIMITS.messageMin),
    );
    expect(
      validateContact({ ...valid, message: 'x'.repeat(CONTACT_LIMITS.messageMax + 1) }, enquiries).message,
    ).toContain(String(CONTACT_LIMITS.messageMax));
    expect(validateContact({ ...valid, message: 'x'.repeat(CONTACT_LIMITS.messageMax) }, enquiries)).toEqual({});
  });

  it('enforces the name length limit', () => {
    expect(validateContact({ ...valid, name: 'n'.repeat(CONTACT_LIMITS.name + 1) }, enquiries).name).toBeDefined();
  });

  it('gives error messages that name the fix, not just the fault', () => {
    const errors = validateContact({ ...valid, email: 'nope' }, enquiries);
    expect(errors.email).toMatch(/valid email address/i);
  });
});
