/**
 * Declaration wording per signer role (BRD p10; SIG-01 … SIG-04 of the task matrix).
 *
 * The wording below is SAMPLE wording drawn from the designs (M18, M25, M53, C43). It is published as
 * version 1 so signing flows work end to end in every environment, but each title and body says that it is
 * pending client approval. The client's approved wording must be published as version 2 through the
 * declarations workflow (draft → second-person approval → publish) before go-live; signatures always bind to
 * the exact version they were made on, so replacing the sample later is safe.
 *
 * Idempotent: a role that already has any declaration version is left untouched (published wording is
 * immutable, declaration_templates_immutable).
 */
import { eq } from 'drizzle-orm';
import { sha256Hex } from '../../../common/utils/crypto';
import type { SignerRole } from '../../schema/_common';
import { declarationTemplates } from '../../schema/master';
import type { Tx } from '../../db.types';

export const SAMPLE_WORDING_NOTICE = 'Sample wording pending client approval. Replace with the approved declaration before go-live.';

export interface DeclarationTemplateSeed {
  code: string;
  role: SignerRole;
  title: string;
  body: string;
  consentText: string;
  prerequisiteTaskCodes: string[];
}

const CONSENT = 'I consent to sign electronically.';

export const DECLARATION_TEMPLATE_SEEDS: readonly DeclarationTemplateSeed[] = [
  {
    code: 'installer-declaration',
    role: 'installer',
    title: 'Installer declaration (sample wording)',
    body:
      'I installed the system recorded for this job, and the equipment, serial numbers and installation evidence in this record are true and correct to the best of my knowledge.\n\n' +
      'I was present on site for the installation stages recorded under my name.\n\n' +
      SAMPLE_WORDING_NOTICE,
    consentText: CONSENT,
    prerequisiteTaskCodes: [],
  },
  {
    code: 'designer-declaration',
    role: 'designer',
    title: 'Designer declaration (sample wording)',
    body: 'I have reviewed the design and equipment configuration against the current installation record.\n\n' + SAMPLE_WORDING_NOTICE,
    consentText: CONSENT,
    prerequisiteTaskCodes: [],
  },
  {
    code: 'electrician-declaration',
    role: 'electrician',
    title: 'Electrical declaration (sample wording)',
    body: 'I have checked the electrical work record and the details entered under my name.\n\n' + SAMPLE_WORDING_NOTICE,
    consentText: CONSENT,
    prerequisiteTaskCodes: [],
  },
  {
    code: 'customer-declaration',
    role: 'customer',
    title: 'Property owner declaration (sample wording)',
    body:
      'I confirm that the system described in this record was installed at my property and that I have received the installation details.\n\n' +
      'I agree to assign the small-scale technology certificates for this system as set out in my agreement with the installer.\n\n' +
      SAMPLE_WORDING_NOTICE,
    consentText: CONSENT,
    prerequisiteTaskCodes: ['SIG-01', 'SIG-02', 'SIG-03'],
  },
];

export async function seedDeclarationTemplates(tx: Tx): Promise<void> {
  const now = new Date();
  for (const d of DECLARATION_TEMPLATE_SEEDS) {
    const [existing] = await tx.select({ id: declarationTemplates.id }).from(declarationTemplates).where(eq(declarationTemplates.role, d.role)).limit(1);
    if (existing) continue;
    await tx.insert(declarationTemplates).values({
      code: d.code,
      role: d.role,
      versionNo: 1,
      title: d.title,
      body: d.body,
      consentText: d.consentText,
      consentVersion: 1,
      bodyHash: sha256Hex(d.body),
      consentTextHash: sha256Hex(d.consentText),
      prerequisiteTaskCodes: d.prerequisiteTaskCodes,
      changeNote: SAMPLE_WORDING_NOTICE,
      status: 'published',
      publishedAt: now,
    });
  }
}
