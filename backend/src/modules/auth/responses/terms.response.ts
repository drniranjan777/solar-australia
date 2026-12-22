import { ApiProperty } from '@nestjs/swagger';
import { TERMS_AUDIENCES, TERMS_DOCUMENT_KINDS } from '../../../database/schema';

/** A published terms version as the user reads it before accepting (BRD p2-52). */
export class TermsDocumentResponse {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: TERMS_DOCUMENT_KINDS }) kind!: string;
  @ApiProperty({ example: 'Terms of use' }) kindLabel!: string;
  @ApiProperty({ enum: TERMS_AUDIENCES }) audience!: string;
  @ApiProperty({ example: 'Solara terms of use' }) title!: string;
  @ApiProperty({ example: 2 }) versionNo!: number;
  @ApiProperty({ description: 'Document text (Markdown).' }) body!: string;
  @ApiProperty({ description: 'Send back when accepting.' }) bodySha256!: string;
  @ApiProperty({ format: 'date-time' }) effectiveFrom!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) publishedAt!: string | null;
  @ApiProperty({ description: 'The user has accepted this version (or an earlier one when re-acceptance is not required).' }) accepted!: boolean;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) acceptedAt!: string | null;
}

/** GET /auth/terms and POST /auth/terms/accept. */
export class TermsStatusResponse {
  @ApiProperty({ description: 'This session must accept before other requests are allowed (403 TERMS_ACCEPTANCE_REQUIRED).' }) required!: boolean;
  @ApiProperty({ description: 'Outstanding terms block sessions of this surface: true on the web portals, false in the field app (field users are never blocked by outstanding terms).' }) enforced!: boolean;
  @ApiProperty({ type: [TermsDocumentResponse], description: 'Current published versions for the surface.' }) documents!: TermsDocumentResponse[];
}

export class MeTermsDocumentRef {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: TERMS_DOCUMENT_KINDS }) kind!: string;
  @ApiProperty() title!: string;
  @ApiProperty() versionNo!: number;
}

/** Me.terms: the shells show the acceptance step while `required` is true. */
export class MeTermsResponse {
  @ApiProperty() required!: boolean;
  @ApiProperty({ type: [MeTermsDocumentRef], description: 'Versions to accept now.' }) pending!: MeTermsDocumentRef[];
}

/** Invitation summary: terms to accept together with the invitation (web surfaces). */
export class InvitationTermsResponse {
  @ApiProperty({ type: [TermsDocumentResponse] }) documents!: TermsDocumentResponse[];
  @ApiProperty({ description: 'Acceptance is required to activate on the web portals.' }) required!: boolean;
}
