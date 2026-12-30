import YAML from 'yaml';
import type { ZodType } from 'astro/zod';
import * as S from './schemas.ts';

const files = import.meta.glob('/content/**/*.yml', { query: '?raw', import: 'default', eager: true }) as Record<
  string,
  string
>;

function load<T>(path: string, schema: ZodType<T>): T {
  const raw = files[`/content/${path}`];
  if (raw === undefined) throw new Error(`Missing content file: content/${path}`);
  const parsed = schema.safeParse(YAML.parse(raw));
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`).join('\n');
    throw new Error(`Invalid content in content/${path}:\n${issues}`);
  }
  return parsed.data;
}

export const site = load('settings/site.yml', S.siteSchema);
export const navigation = load('settings/navigation.yml', S.navigationSchema);
export const footer = load('settings/footer.yml', S.footerSchema);
export const contact = load('settings/contact.yml', S.contactSchema);
export const social = load('settings/social.yml', S.socialSchema);
export const taxonomies = load('settings/taxonomies.yml', S.taxonomiesSchema);
export const identity = load('foundation/identity.yml', S.identitySchema);
export const principles = load('foundation/principles.yml', S.principlesSchema);
export const values = load('foundation/values.yml', S.valuesSchema);
export const roles = load('foundation/roles.yml', S.rolesSchema);
export const disciplines = load('foundation/disciplines.yml', S.disciplinesSchema);
export const standards = load('foundation/publication-standards.yml', S.standardsSchema);
export const home = load('pages/home.yml', S.homeSchema);
export const about = load('pages/about.yml', S.aboutSchema);
export const governance = load('pages/governance.yml', S.governanceSchema);
export const declaration = load('pages/declaration.yml', S.declarationSchema);
export const charter = load('pages/charter.yml', S.charterSchema);
export const privacy = load('pages/privacy.yml', S.privacySchema);
