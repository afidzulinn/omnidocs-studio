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
}

export interface WordContent {
  html: string;
  pageSize: 'A4' | 'Letter' | 'Legal';
  orientation: 'portrait' | 'landscape';
  margins: { top: number; right: number; bottom: number; left: number };
  headerText: string;
  footerText: string;
  showPageNumbers: boolean;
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

export interface SheetTab {
  id: string;
  name: string;
  rows: number;
  cols: number;
  colWidths: Record<number, number>;
  cells: Record<string, CellData>;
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

export interface PdfContent {
  pageCount: number;
  annotations: PdfAnnotation[];
  deletedPages?: number[];
  rotations?: Record<number, number>;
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

// Pillar 2: DocSpace Rooms
export type RoomType = 'collaboration' | 'public' | 'form-filling' | 'custom';

export interface RoomMember {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'editor' | 'filler' | 'viewer';
}

export interface DocSpaceRoom {
  id: string;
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
