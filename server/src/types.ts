export type DocumentType = 'word' | 'cell' | 'slide' | 'pdf' | 'form';

export interface CommentItem {
  id: string;
  author: string;
  text: string;
  createdAt: string;
  resolved?: boolean;
  anchor?: string;
}

export interface VersionEntry {
  id: string;
  label: string;
  savedAt: string;
  sizeBytes: number;
  author?: string;
  hasSnapshot?: boolean;
}

export interface VersionSnapshot extends VersionEntry {
  documentId: string;
  content: StudioContent;
}

export interface VersionDiffLine {
  type: 'equal' | 'add' | 'remove';
  text: string;
}

export interface VersionDiffResult {
  version: VersionSnapshot;
  compareLabel: string;
  summary: { added: number; removed: number; unchanged: number };
  lines: VersionDiffLine[];
}

export interface AuthUser {
  id: string;
  tenantId: string;
  name: string;
  email: string;
  globalRole: 'admin' | 'member';
  createdAt: string;
}

export interface TenantRecord {
  id: string;
  name: string;
  plan: 'starter' | 'business' | 'enterprise';
  createdAt: string;
}

export interface WordContent {
  html: string;
  pageSize: 'A4' | 'Letter' | 'Legal';
  orientation: 'portrait' | 'landscape';
  margins: { top: number; right: number; bottom: number; left: number };
  headerText: string;
  footerText: string;
  showPageNumbers: boolean;
  columns?: 1 | 2 | 3;
  watermarkText?: string;
  trackChanges?: boolean;
  footnotes?: Array<{ id: string; text: string }>;
}

export interface CellStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color?: string;
  bg?: string;
  align?: 'left' | 'center' | 'right';
  format?: 'general' | 'number' | 'currency' | 'percent';
  fontSize?: number;
}

export interface CellData {
  raw: string;
  style?: CellStyle;
}

export interface ConditionalRule {
  id: string;
  range: string; // e.g. "B2:E10"
  operator: 'gt' | 'lt' | 'eq' | 'contains';
  value: string;
  bg: string;
  color?: string;
}

export interface SheetTab {
  id: string;
  name: string;
  rows: number;
  cols: number;
  colWidths: Record<number, number>;
  cells: Record<string, CellData>;
  freezeRows?: number;
  freezeCols?: number;
  merges?: string[]; // e.g. ["A1:C1"]
  conditionalRules?: ConditionalRule[];
}

export interface CellContent {
  sheets: SheetTab[];
  activeSheetId: string;
}

export type SlideElementType = 'text' | 'rect' | 'ellipse' | 'triangle' | 'line' | 'image';

export interface SlideElement {
  id: string;
  type: SlideElementType;
  x: number;
  y: number;
  w: number;
  h: number;
  text?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  align?: 'left' | 'center' | 'right';
  color?: string;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  borderRadius?: number;
  src?: string;
  opacity?: number;
  animation?: 'none' | 'fade-in' | 'slide-up' | 'zoom-in';
}

export interface SlidePage {
  id: string;
  title: string;
  background: string;
  transition: 'none' | 'fade' | 'slide' | 'zoom';
  notes: string;
  elements: SlideElement[];
}

export interface SlideContent {
  theme: 'light' | 'executive' | 'editorial' | 'midnight';
  slides: SlidePage[];
}

export type PdfAnnotationType = 'text' | 'highlight' | 'note' | 'redact' | 'draw' | 'signature';

export interface PdfAnnotation {
  id: string;
  page: number;
  type: PdfAnnotationType;
  x: number;
  y: number;
  w?: number;
  h?: number;
  text?: string;
  color?: string;
  fontSize?: number;
  points?: Array<{ x: number; y: number }>;
  author?: string;
  createdAt?: string;
}

export interface PdfAcroField {
  name: string;
  type: 'text' | 'checkbox' | 'dropdown' | 'other';
  value: string | boolean;
  options?: string[];
}

export interface PdfDigitalSeal {
  signerName: string;
  signerEmail: string;
  signedAt: string;
  sha256: string;
  certificateFingerprint: string;
  reason?: string;
}

export interface PdfContent {
  pageCount: number;
  annotations: PdfAnnotation[];
  deletedPages?: number[];
  rotations?: Record<number, number>;
  pageOrder?: number[];
  watermarkText?: string;
  acroFormFields?: PdfAcroField[];
  digitalSeal?: PdfDigitalSeal;
}

// Pillar 2: DocSpace Forms
export type FormFieldType = 'text' | 'textarea' | 'email' | 'number' | 'date' | 'select' | 'checkbox' | 'signature';

export interface FormField {
  id: string;
  label: string;
  type: FormFieldType;
  required?: boolean;
  placeholder?: string;
  options?: string[]; // for select
}

export interface FormSubmission {
  id: string;
  submittedBy: string;
  submittedAt: string;
  answers: Record<string, string | boolean>;
}

export interface FormContent {
  description: string;
  fields: FormField[];
  submissions: FormSubmission[];
}

export type StudioContent = WordContent | CellContent | SlideContent | PdfContent | FormContent;

export interface StudioDocumentMeta {
  id: string;
  tenantId?: string;
  title: string;
  type: DocumentType;
  extension: string;
  roomId?: string;
  createdAt: string;
  updatedAt: string;
  sizeBytes: number;
  favorite?: boolean;
  comments: CommentItem[];
  versions: VersionEntry[];
}

export interface StudioDocument extends StudioDocumentMeta {
  content: StudioContent;
}

// Pillar 2: DocSpace Rooms (including Enterprise VDR)
export type RoomType = 'collaboration' | 'public' | 'form-filling' | 'custom' | 'vdr';

export interface AuditLogEntry {
  id: string;
  actor: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt: string;
}

export interface WorkspaceBranding {
  brandName: string;
  tagline: string;
  primaryColor: string;
  accentColor: string;
  logoUrl: string;
  defaultWatermark: string;
  enterpriseFeaturesEnabled: boolean;
}

export interface RoomMember {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'editor' | 'filler' | 'viewer';
}

export interface DocSpaceRoom {
  id: string;
  tenantId?: string;
  name: string;
  description: string;
  roomType: RoomType;
  color: string;
  shareToken: string;
  members: RoomMember[];
  createdAt: string;
}

// Pillar 6: Plugins
export interface StudioPlugin {
  id: string;
  name: string;
  version: string;
  description: string;
  author: string;
  category: 'productivity' | 'analysis' | 'templates' | 'security' | 'ai';
  supportedTypes: DocumentType[];
  enabled: boolean;
  builtIn: boolean;
  actionLabel: string;
  webhookUrl?: string;
}

// Pillar 7: Integration API (Keys & Webhooks)
export interface IntegrationApiKey {
  id: string;
  name: string;
  prefix: string;
  token: string;
  scopes: string[];
  createdAt: string;
}

export interface IntegrationWebhook {
  id: string;
  url: string;
  events: string[];
  active: boolean;
  createdAt: string;
  lastTriggeredAt?: string;
  lastStatus?: number;
}
