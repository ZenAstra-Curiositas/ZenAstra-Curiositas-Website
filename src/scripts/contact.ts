import { validateContact, type ContactErrors, type ContactValues } from '../lib/contact-validation.ts';

/**
 * Contact form: inline, accessible validation, then a background POST to the configured form endpoint.
 * Nothing is stored by this website. Without JavaScript the browser validates and submits the form itself.
 */
const FIELDS = ['name', 'email', 'enquiry', 'message'] as const;

export function initContact(): void {
  const form = document.querySelector<HTMLFormElement>('[data-contact-form]');
  const status = form?.querySelector<HTMLElement>('[data-form-status]');
  const submit = form?.querySelector<HTMLButtonElement>('button[type="submit"]');
  const subject = form?.querySelector<HTMLInputElement>('input[name="_subject"]');
  if (!form || !status || !submit) return;

  // The script shows its own messages (tied to each field with aria-describedby), so the browser's pop-ups are off.
  form.noValidate = true;
  const enquiryField = form.elements.namedItem('enquiry') as HTMLSelectElement | null;
  const allowed = Array.from(enquiryField?.options ?? [])
    .map((o) => o.value)
    .filter(Boolean);

  const control = (name: string) =>
    form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null;
  const read = (): ContactValues => {
    const v = {} as ContactValues;
    for (const f of FIELDS) v[f] = control(f)?.value ?? '';
    return v;
  };

  const showStatus = (type: 'info' | 'success' | 'error', text: string, focus = false) => {
    status.className = `form-status form-status--${type}`;
    status.setAttribute('role', type === 'error' ? 'alert' : 'status');
    status.textContent = text;
    status.hidden = false;
    if (focus) status.focus();
  };

  const setError = (name: (typeof FIELDS)[number], message?: string) => {
    const input = control(name);
    const slot = form.querySelector<HTMLElement>(`[data-error-for="${name}"]`);
    if (!input || !slot) return;
    slot.textContent = message ?? '';
    slot.hidden = !message;
    if (message) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  };
  const showErrors = (errors: ContactErrors) => FIELDS.forEach((f) => setError(f, errors[f]));

  const syncSubject = () => {
    const label = enquiryField?.selectedOptions[0]?.textContent?.trim();
    if (subject) subject.value = label ? `ZAC website enquiry: ${label}` : 'ZAC website enquiry';
  };
  enquiryField?.addEventListener('change', syncSubject);

  // Once a field has been flagged, re-check it as the person fixes it, so the error goes away at once.
  for (const f of FIELDS) {
    const el = control(f);
    const recheck = () => {
      if (el?.getAttribute('aria-invalid') === 'true') setError(f, validateContact(read(), allowed)[f]);
    };
    el?.addEventListener('input', recheck);
    el?.addEventListener('change', recheck);
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errors = validateContact(read(), allowed);
    showErrors(errors);
    const first = FIELDS.find((f) => errors[f]);
    if (first) {
      showStatus('error', 'Your message has not been sent. Please correct the fields marked with an error.');
      control(first)?.focus();
      return;
    }

    const data = new FormData(form);
    // Honeypot: bots see the success message; nothing is sent.
    if (data.get('_gotcha')) return showStatus('success', 'Thank you. Your message has been sent.', true);

    submit.disabled = true;
    submit.setAttribute('aria-busy', 'true');
    showStatus('info', 'Sending…');
    try {
      const res = await fetch(form.action, { method: 'POST', body: data, headers: { Accept: 'application/json' } });
      const json = (await res.json().catch(() => ({}))) as { errors?: { message?: string }[] };
      if (res.ok) {
        form.reset();
        syncSubject();
        showStatus('success', 'Thank you. Your message has been sent.', true);
      } else {
        const msg = json.errors
          ?.map((x) => x.message)
          .filter(Boolean)
          .join(' ');
        showStatus('error', msg || 'Your message could not be sent. Please check the form and try again.', true);
      }
    } catch {
      showStatus('error', 'Your message could not be sent because the connection failed. Please try again.', true);
    } finally {
      submit.disabled = false;
      submit.removeAttribute('aria-busy');
    }
  });
}
