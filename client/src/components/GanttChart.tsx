import { useEffect, useMemo, useRef } from 'react';
import { addDays, compareDate, dayOfWeek, formatDisplay, formatShort } from '@shared/dateUtil.js';
import { GanttLayout, type GanttScale } from '@shared/ganttLayout.js';
import type { TaskDependency, TaskItem } from '@shared/types.js';

const HEADER_HEIGHT = 44;
const COL_TITLE = 226;
const COL_ASSIGNEE = 74;
const COL_PERIOD = 116;
const COL_PROGRESS = 44;
const LEFT_WIDTH = COL_TITLE + COL_ASSIGNEE + COL_PERIOD + COL_PROGRESS;

/** 色を明るく／暗くする。 */
function shade(hex: string, ratio: number): string {
  const normalized = /^#[0-9A-Fa-f]{6}$/.test(hex) ? hex : '#4A7EBB';
  const to = ratio > 0 ? 255 : 0;
  const amount = Math.abs(ratio);
  const channel = (start: number) =>
    Math.round(Number.parseInt(normalized.slice(start, start + 2), 16) * (1 - amount) + to * amount);
  return `rgb(${channel(1)}, ${channel(3)}, ${channel(5)})`;
}

/**
 * ガントチャート（要件②）。
 * 座標計算は shared/ganttLayout.ts（WinForms 版と同じロジック）に任せ、ここでは SVG 描画のみ行う。
 */
export function GanttChart({
  tasks,
  dependencies,
  scale,
  today,
  selectedTaskId,
  onSelect,
  onOpen,
  scrollToTodayKey,
}: {
  tasks: TaskItem[];
  dependencies: TaskDependency[];
  scale: GanttScale;
  today: string;
  selectedTaskId: number | null;
  onSelect: (task: TaskItem) => void;
  onOpen: (task: TaskItem) => void;
  /** 値が変わるたびに本日位置へスクロールする。 */
  scrollToTodayKey: number;
}) {
  const layout = useMemo(() => GanttLayout.create(tasks, scale, today), [tasks, scale, today]);
  const scrollRef = useRef<HTMLDivElement>(null);

  const timelineWidth = Math.max(320, layout.totalWidth);
  const bodyHeight = Math.max(layout.rowHeight, layout.totalHeight);
  const todayX = layout.xOf(today);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    // 左側の固定列の分を差し引き、時間軸の表示領域の中央に本日が来るようにする
    const visibleTimelineWidth = Math.max(120, element.clientWidth - LEFT_WIDTH);
    element.scrollLeft = Math.max(0, todayX - visibleTimelineWidth / 2);
  }, [scrollToTodayKey, todayX, scale]);

  if (layout.rows.length === 0) {
    return <div className="empty">表示対象のタスクがありません。条件を変更してください。</div>;
  }

  const minorTicks = layout.minorTicks();
  const majorTicks = layout.majorTicks();
  const rowIndexById = new Map(layout.rows.map((row) => [row.task.taskId, row]));

  return (
    <div className="gantt-wrap" ref={scrollRef}>
      <div style={{ width: LEFT_WIDTH + timelineWidth, position: 'relative' }}>
        {/* ---------------- ヘッダー ---------------- */}
        <div style={{ display: 'flex', position: 'sticky', top: 0, zIndex: 3 }}>
          <div
            style={{
              width: LEFT_WIDTH,
              minWidth: LEFT_WIDTH,
              height: HEADER_HEIGHT,
              position: 'sticky',
              left: 0,
              zIndex: 4,
              background: '#eceff6',
              borderRight: '1px solid #c6ced8',
              borderBottom: '1px solid #c6ced8',
              display: 'flex',
              alignItems: 'center',
              fontWeight: 700,
              fontSize: 12,
              color: '#283446',
            }}
          >
            <span style={{ width: COL_TITLE, paddingLeft: 8 }}>タスク</span>
            <span style={{ width: COL_ASSIGNEE }}>担当</span>
            <span style={{ width: COL_PERIOD }}>予定期間</span>
            <span style={{ width: COL_PROGRESS, textAlign: 'right', paddingRight: 6 }}>進捗</span>
          </div>

          <svg width={timelineWidth} height={HEADER_HEIGHT} style={{ background: '#eceff6', display: 'block' }}>
            {majorTicks.map((tick) => (
              <g key={`major-${tick.date}`}>
                <line x1={tick.x} y1={0} x2={tick.x} y2={HEADER_HEIGHT} stroke="#ced6e2" />
                <text x={tick.x + 5} y={15} fontSize="11.5" fontWeight="700" fill="#283446">
                  {tick.label}
                </text>
              </g>
            ))}
            {minorTicks.map((tick) => {
              const weekday = dayOfWeek(tick.date);
              const color = weekday === 0 ? '#be3c3c' : weekday === 6 ? '#325aaf' : '#465060';
              return (
                <g key={`minor-${tick.date}`}>
                  {scale === 'day' && (weekday === 0 || weekday === 6) ? (
                    <rect x={tick.x} y={22} width={tick.width} height={HEADER_HEIGHT - 22} fill="#f2f4f8" />
                  ) : null}
                  <line x1={tick.x} y1={22} x2={tick.x} y2={HEADER_HEIGHT} stroke="#ced6e2" />
                  {tick.width >= 14 ? (
                    <text x={tick.x + tick.width / 2} y={37} fontSize="10.5" fill={color} textAnchor="middle">
                      {tick.label}
                    </text>
                  ) : null}
                </g>
              );
            })}
            <line x1={0} y1={HEADER_HEIGHT - 0.5} x2={timelineWidth} y2={HEADER_HEIGHT - 0.5} stroke="#c6ced8" />
            <line x1={todayX} y1={18} x2={todayX} y2={HEADER_HEIGHT} stroke="var(--today-line)" strokeDasharray="3 3" />
            <rect x={todayX - 16} y={2} width={32} height={15} rx="3" fill="var(--today-line)" />
            <text x={todayX} y={13} fontSize="10" fill="#fff" textAnchor="middle">
              本日
            </text>
          </svg>
        </div>

        {/* ---------------- 本体 ---------------- */}
        <div style={{ display: 'flex' }}>
          <div
            style={{
              width: LEFT_WIDTH,
              minWidth: LEFT_WIDTH,
              position: 'sticky',
              left: 0,
              zIndex: 2,
              background: '#fff',
              borderRight: '1px solid #c6ced8',
            }}
          >
            {layout.rows.map((row, index) => {
              const task = row.task;
              const selected = task.taskId === selectedTaskId;
              const background = selected
                ? 'var(--accent-light)'
                : row.indentLevel === 0
                  ? '#f3f6fa'
                  : index % 2 === 0
                    ? '#fff'
                    : 'var(--grid-alt)';
              return (
                <div
                  key={task.taskId}
                  onClick={() => onSelect(task)}
                  onDoubleClick={() => onOpen(task)}
                  title={`${task.taskCode} ${task.title}`}
                  style={{
                    height: layout.rowHeight,
                    display: 'flex',
                    alignItems: 'center',
                    background,
                    borderBottom: '1px solid var(--grid-line)',
                    cursor: 'pointer',
                    fontSize: 12,
                  }}
                >
                  <span
                    style={{
                      width: 3,
                      height: layout.rowHeight - 10,
                      background: task.categoryColor,
                      marginLeft: 2,
                      borderRadius: 2,
                    }}
                  />
                  <span
                    style={{
                      width: COL_TITLE - 5,
                      paddingLeft: 6 + row.indentLevel * 14,
                      fontWeight: row.indentLevel === 0 ? 700 : 400,
                      color: task.statusKind === 'CANCELED' ? 'var(--sub-text)' : '#222c3c',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {task.unreadCommentCount > 0 ? '● ' : ''}
                    {task.title}
                  </span>
                  <span
                    style={{
                      width: COL_ASSIGNEE,
                      color: '#465060',
                      fontSize: 11,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {task.assigneeName}
                  </span>
                  <span
                    style={{
                      width: COL_PERIOD,
                      fontSize: 11,
                      color: task.delayDays > 0 ? 'var(--danger-text)' : '#465060',
                    }}
                  >
                    {task.plannedStartDate && task.plannedEndDate
                      ? `${formatShort(task.plannedStartDate)} - ${formatShort(task.plannedEndDate)}`
                      : '－'}
                  </span>
                  <span style={{ width: COL_PROGRESS, textAlign: 'right', paddingRight: 6, fontSize: 11, color: '#465060' }}>
                    {task.progressRate}%
                  </span>
                </div>
              );
            })}
          </div>

          <svg width={timelineWidth} height={bodyHeight} style={{ display: 'block', background: '#fff' }}>
            <defs>
              <marker id="gantt-arrow" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
                <path d="M0,0 L6,3 L0,6 Z" fill="#6e7c94" />
              </marker>
            </defs>

            {/* 週末の網掛けと縦グリッド */}
            {minorTicks.map((tick) => {
              const weekday = dayOfWeek(tick.date);
              return (
                <g key={`grid-${tick.date}`}>
                  {scale === 'day' && (weekday === 0 || weekday === 6) ? (
                    <rect
                      x={tick.x}
                      y={0}
                      width={tick.width}
                      height={bodyHeight}
                      fill={weekday === 0 ? 'var(--holiday-back)' : 'var(--weekend-back)'}
                    />
                  ) : null}
                  <line x1={tick.x} y1={0} x2={tick.x} y2={bodyHeight} stroke="#ebeff5" />
                </g>
              );
            })}
            {majorTicks.map((tick) => (
              <line key={`gridm-${tick.date}`} x1={tick.x} y1={0} x2={tick.x} y2={bodyHeight} stroke="#dce2ec" />
            ))}

            {/* 行の背景 */}
            {layout.rows.map((row, index) => {
              const selected = row.task.taskId === selectedTaskId;
              const background = selected
                ? 'var(--accent-light)'
                : row.indentLevel === 0
                  ? '#f6f8fb'
                  : index % 2 === 0
                    ? 'transparent'
                    : 'var(--grid-alt)';
              return (
                <g key={`row-${row.task.taskId}`}>
                  {background === 'transparent' ? null : (
                    <rect x={0} y={layout.yOf(index)} width={timelineWidth} height={layout.rowHeight} fill={background} />
                  )}
                  <line
                    x1={0}
                    y1={layout.yOf(index) + layout.rowHeight - 0.5}
                    x2={timelineWidth}
                    y2={layout.yOf(index) + layout.rowHeight - 0.5}
                    stroke="var(--grid-line)"
                  />
                </g>
              );
            })}

            {/* 依存関係 */}
            {scale !== 'month' &&
              dependencies.map((dependency) => {
                const preRow = rowIndexById.get(dependency.predecessorTaskId);
                const sucRow = rowIndexById.get(dependency.successorTaskId);
                if (!preRow || !sucRow) return null;
                const preBar = layout.plannedBar(preRow.task);
                const sucBar = layout.plannedBar(sucRow.task);
                if (!preBar || !sucBar) return null;

                const x1 = preBar.x + preBar.width;
                const y1 = layout.yOf(preRow.rowIndex) + layout.rowHeight / 2;
                const x2 = sucBar.x;
                const y2 = layout.yOf(sucRow.rowIndex) + layout.rowHeight / 2;
                const midX = x2 >= x1 + 12 ? x1 + (x2 - x1) / 2 : x1 + 10;

                return (
                  <polyline
                    key={dependency.dependencyId}
                    points={`${x1},${y1} ${midX},${y1} ${midX},${y2} ${x2 - 3},${y2}`}
                    fill="none"
                    stroke="#6e7c94"
                    strokeWidth="1.2"
                    markerEnd="url(#gantt-arrow)"
                  />
                );
              })}

            {/* バー */}
            {layout.rows.map((row) => {
              const task = row.task;
              const planned = layout.plannedBar(task);
              if (!planned) return null;

              const y = layout.yOf(row.rowIndex);
              const centerY = y + layout.rowHeight / 2;
              const color = task.categoryColor;
              const tooltip = buildTooltip(task);

              if (task.isMilestone) {
                const size = 7;
                const done = task.statusKind === 'DONE';
                return (
                  <g key={`bar-${task.taskId}`} onClick={() => onSelect(task)} onDoubleClick={() => onOpen(task)}>
                    <polygon
                      points={`${planned.x},${centerY - size} ${planned.x + size},${centerY} ${planned.x},${centerY + size} ${planned.x - size},${centerY}`}
                      fill={done ? color : '#fff'}
                      stroke={shade(color, -0.2)}
                      strokeWidth="1.6"
                    >
                      <title>{tooltip}</title>
                    </polygon>
                  </g>
                );
              }

              if (row.indentLevel === 0) {
                const barHeight = 10;
                const top = centerY - barHeight / 2;
                const doneWidth = (planned.width * task.progressRate) / 100;
                return (
                  <g key={`bar-${task.taskId}`} onClick={() => onSelect(task)} onDoubleClick={() => onOpen(task)}>
                    <rect x={planned.x} y={top} width={planned.width} height={barHeight} rx="2" fill="#788496">
                      <title>{tooltip}</title>
                    </rect>
                    {doneWidth > 0 ? (
                      <rect x={planned.x} y={top} width={doneWidth} height={barHeight} rx="2" fill="#3c4a60" />
                    ) : null}
                    <line x1={planned.x} y1={top} x2={planned.x} y2={top + barHeight + 3} stroke="#5a6678" strokeWidth="1.5" />
                    <line
                      x1={planned.x + planned.width}
                      y1={top}
                      x2={planned.x + planned.width}
                      y2={top + barHeight + 3}
                      stroke="#5a6678"
                      strokeWidth="1.5"
                    />
                    <text x={planned.x + planned.width + 6} y={centerY + 4} fontSize="10.5" fill="var(--sub-text)">
                      {task.progressRate}%
                    </text>
                  </g>
                );
              }

              const barHeight = 14;
              const top = centerY - barHeight / 2;
              const baseColor =
                task.statusKind === 'CANCELED'
                  ? '#bec2c8'
                  : task.statusKind === 'SUSPENDED'
                    ? '#c6be8c'
                    : shade(color, 0.62);
              const progressWidth = (planned.width * task.progressRate) / 100;
              const actual = layout.actualBar(task, today);

              return (
                <g key={`bar-${task.taskId}`} onClick={() => onSelect(task)} onDoubleClick={() => onOpen(task)}>
                  <rect x={planned.x} y={top} width={planned.width} height={barHeight} rx="3" fill={baseColor}>
                    <title>{tooltip}</title>
                  </rect>
                  {progressWidth > 1 ? (
                    <rect x={planned.x} y={top} width={progressWidth} height={barHeight} rx="3" fill={color} />
                  ) : null}
                  <rect
                    x={planned.x}
                    y={top}
                    width={planned.width}
                    height={barHeight}
                    rx="3"
                    fill="none"
                    stroke={task.delayDays > 0 ? 'var(--today-line)' : shade(color, -0.15)}
                    strokeWidth={task.delayDays > 0 ? 1.6 : 1}
                  />
                  {actual && task.statusKind !== 'NOT_STARTED' ? (
                    <rect x={actual.x} y={top + barHeight + 1} width={actual.width} height={3} fill="#5a6678" opacity="0.6" />
                  ) : null}
                  {scale !== 'month' ? (
                    <text
                      x={planned.x + planned.width + 6}
                      y={centerY + 4}
                      fontSize="10.5"
                      fill={task.delayDays > 0 ? 'var(--danger-text)' : 'var(--sub-text)'}
                    >
                      {task.delayDays > 0 ? `${task.progressRate}%（${task.delayDays}日遅延）` : `${task.progressRate}%`}
                    </text>
                  ) : null}
                </g>
              );
            })}

            <line x1={todayX} y1={0} x2={todayX} y2={bodyHeight} stroke="var(--today-line)" strokeWidth="1.4" strokeDasharray="4 3" />
          </svg>
        </div>
      </div>
    </div>
  );
}

function buildTooltip(task: TaskItem): string {
  const lines = [
    `${task.taskCode}  ${task.title}`,
    `状態: ${task.statusName}（進捗 ${task.progressRate}%）`,
    `カテゴリ: ${task.categoryName}`,
    `担当: ${task.assigneeName || '未割当'}`,
    `予定: ${formatDisplay(task.plannedStartDate)} ～ ${formatDisplay(task.plannedEndDate)}`,
    `実績: ${formatDisplay(task.actualStartDate)} ～ ${formatDisplay(task.actualEndDate)}`,
    `工数: 予定 ${task.estimateHours}h / 実績 ${task.actualHours}h`,
  ];
  if (task.delayDays > 0) lines.push(`遅延: ${task.delayDays}日`);
  if (task.commentCount > 0) {
    lines.push(`チャット: ${task.commentCount}件${task.unreadCommentCount > 0 ? `（未読 ${task.unreadCommentCount}）` : ''}`);
  }
  return lines.join('\n');
}

/** 期間の前後判定に使う（ガント外からも参照できるように公開）。 */
export const ganttHelpers = { addDays, compareDate };
