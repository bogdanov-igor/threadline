// Единственная точка, откуда интерфейс берёт модель графа потока: чистые функции и типы ядра (@threadline/core/flow).
import type { RequestStatus } from '@threadline/core/search';

export {
  attemptStrip,
  buildFlowGraph,
  failureLook,
  canvasSize,
  COMPACT_HEIGHT,
  edgeMinlen,
  FRAME,
  GROUP_HEADER,
  hasNote,
  JUNCTION_SIZE,
  LAYOUT,
  locate,
  logsByStep,
  MAX_EXPANDED,
  nextNode,
  NODE_HEIGHT,
  NODE_WIDTH,
  nodeBoxSize,
  nodeSize,
  NOTE_ROOM,
  REF_GAP,
  relatedKey,
  representative,
  RETRY_WIDTH,
  visibleGraph,
} from '@threadline/core/flow';
export type {
  EdgeHint,
  FailureLook,
  FlowCatalogStatus,
  FlowEdge,
  FlowEdgeKind,
  FlowGraph,
  FlowMark,
  FlowNode,
  FlowRole,
  FlowTone,
  FlowView,
  FlowViewNode,
  NavKey,
  RelatedFlow,
} from '@threadline/core/flow';

/** Где выбранный шаг на видимом графе: свёрнутая группа даёт «шаг index из of». */
export interface Located {
  nodeId: string;
  index: number;
  of: number;
}

/** Рамка проекта на холсте: подписи готовы, раскладка резервирует под неё место. */
export interface FlowFrame {
  title: string;
  duration: string;
  note?: string | undefined;
}

/** Итог запроса для узла входа: «Итог: сбой» или «Итог: отказ», время первой записи. */
export interface FlowEntryInfo {
  status: RequestStatus;
  time: string;
}
