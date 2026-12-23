import type { RichDoc } from '../richtext/model';

/** p: pen pressure (0..1) for freehand strokes drawn with a stylus. */
export type Point = { x: number; y: number; p?: number };

/** Board background. "Blank" is `grid: false`, so old boards keep working. */
export type Paper = 'dots' | 'lined' | 'graph' | 'cornell';

export type Tool = 'select' | 'hand' | 'text' | 'rectangle' | 'ellipse' | 'arrow' | 'line' | 'draw' | 'highlighter' | 'eraser';

export type StrokeStyle = 'solid' | 'dashed' | 'dotted';
export type FillStyle = 'none' | 'tint' | 'solid';
export type FontFamily = 'hand' | 'sans' | 'serif' | 'mono';
export type Roundness = 'sharp' | 'round';

interface BaseElement {
  id: string;
  /** Top-left of the unrotated bounding box, in world units. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Rotation in radians around the box centre. */
  angle: number;
  opacity: number;
  locked?: boolean;
  /** Elements sharing a group id are selected, moved and styled together. */
  groupId?: string;
}

export interface ShapeStyle {
  strokeColor: string;
  fillColor: string;
  fillStyle: FillStyle;
  strokeWidth: number;
  strokeStyle: StrokeStyle;
}

export interface RectangleElement extends BaseElement, ShapeStyle {
  type: 'rectangle';
  roundness: Roundness;
}

export interface EllipseElement extends BaseElement, ShapeStyle {
  type: 'ellipse';
}

/** Lines and arrows: points are relative to (x, y) and normalised so the bbox starts at 0,0. */
export interface LinearElement extends BaseElement, ShapeStyle {
  type: 'line' | 'arrow';
  points: Point[];
  startArrow: boolean;
  endArrow: boolean;
}

export interface FreedrawElement extends BaseElement, ShapeStyle {
  type: 'draw';
  points: Point[];
  /** A highlighter stroke: even width (strokeWidth = its full width), see-through, drawn behind text. */
  highlight?: boolean;
}

export interface TextElement extends BaseElement {
  type: 'text';
  doc: RichDoc;
  fontSize: number;
  fontFamily: FontFamily;
  color: string;
  /** auto: the box grows with its content; fixed: width is set and text wraps. */
  widthMode: 'auto' | 'fixed';
}

/** A pasted image, stored inline as a data URL so boards stay self-contained. */
export interface ImageElement extends BaseElement {
  type: 'image';
  src: string;
}

export type GlyphElement = RectangleElement | EllipseElement | LinearElement | FreedrawElement | TextElement | ImageElement;
export type ElementType = GlyphElement['type'];

export interface Viewport {
  /** Screen = world * zoom + (x, y). */
  x: number;
  y: number;
  zoom: number;
}

export interface StyleDefaults extends ShapeStyle {
  roundness: Roundness;
  fontSize: number;
  fontFamily: FontFamily;
  textColor: string;
  opacity: number;
}
