/** 依存ライブラリを使わない SVG グラフ（WinForms 版の自前描画と同じ見た目にしている）。 */

export interface BarItem {
  label: string;
  value: number;
  color: string;
  valueText?: string;
}

/** 横棒グラフ（目的別カテゴリの件数など）。 */
export function HorizontalBarChart({
  items,
  labelWidth = 150,
  barHeight = 18,
  gap = 10,
  emptyText = 'データがありません',
}: {
  items: BarItem[];
  labelWidth?: number;
  barHeight?: number;
  gap?: number;
  emptyText?: string;
}) {
  if (items.length === 0) {
    return <div className="empty">{emptyText}</div>;
  }

  const max = Math.max(1, ...items.map((i) => i.value));
  const height = items.length * (barHeight + gap) + 6;
  const valueWidth = 46;

  return (
    <svg className="chart" viewBox={`0 0 600 ${height}`} width="100%" height={height} preserveAspectRatio="none">
      {items.map((item, index) => {
        const y = index * (barHeight + gap) + 3;
        const trackWidth = 600 - labelWidth - valueWidth - 12;
        const width = item.value > 0 ? Math.max(4, (trackWidth * item.value) / max) : 0;
        return (
          <g key={item.label}>
            <text x={2} y={y + barHeight / 2 + 4} fontSize="11" fill="#303a4a">
              {item.label}
            </text>
            <rect x={labelWidth} y={y} width={trackWidth} height={barHeight} rx="3" fill="#f0f3f8" />
            {width > 0 ? <rect x={labelWidth} y={y} width={width} height={barHeight} rx="3" fill={item.color} /> : null}
            <text x={600 - 4} y={y + barHeight / 2 + 4} fontSize="11" fill="#3c4656" textAnchor="end">
              {item.valueText ?? item.value}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export interface Series {
  name: string;
  color: string;
  values: number[];
  kind?: 'bar' | 'line';
}

/** 月別の縦棒＋折れ線グラフ。 */
export function MonthlyChart({
  categories,
  series,
  height = 240,
  emptyText = 'データがありません',
}: {
  categories: string[];
  series: Series[];
  height?: number;
  emptyText?: string;
}) {
  if (categories.length === 0 || series.length === 0) {
    return <div className="empty">{emptyText}</div>;
  }

  const width = 640;
  const plotLeft = 44;
  const plotRight = width - 12;
  const plotTop = 10;
  const plotBottom = height - 26;

  const maxValue = Math.max(0, ...series.flatMap((s) => s.values));
  const axisMax = calculateAxisMax(maxValue);
  const gridCount = 4;
  const slotWidth = (plotRight - plotLeft) / categories.length;
  const barSeries = series.filter((s) => (s.kind ?? 'bar') === 'bar');
  const lineSeries = series.filter((s) => s.kind === 'line');
  const barWidth = Math.max(4, Math.min(18, (slotWidth - 10) / Math.max(1, barSeries.length)));

  const yOf = (value: number) => plotBottom - ((plotBottom - plotTop) * value) / axisMax;

  return (
    <div>
      <div className="legend">
        {series.map((s) => (
          <span className="legend-item" key={s.name}>
            <span
              className="legend-swatch"
              style={{ background: s.color, borderRadius: s.kind === 'line' ? '50%' : 2 }}
            />
            {s.name}
          </span>
        ))}
      </div>
      <svg className="chart" viewBox={`0 0 ${width} ${height}`} width="100%" height={height}>
        {Array.from({ length: gridCount + 1 }, (_, i) => {
          const value = (axisMax * i) / gridCount;
          const y = yOf(value);
          return (
            <g key={i}>
              <line x1={plotLeft} y1={y} x2={plotRight} y2={y} stroke="#e8ecf3" />
              <text x={plotLeft - 6} y={y + 4} fontSize="10" fill="#697382" textAnchor="end">
                {formatTick(value)}
              </text>
            </g>
          );
        })}

        <line x1={plotLeft} y1={plotBottom} x2={plotRight} y2={plotBottom} stroke="#c8d0dc" />

        {categories.map((label, index) => {
          const slotCenter = plotLeft + slotWidth * (index + 0.5);
          let x = slotCenter - (barWidth * barSeries.length) / 2;
          return (
            <g key={label}>
              {barSeries.map((s) => {
                const value = s.values[index] ?? 0;
                const barHeight = axisMax <= 0 ? 0 : ((plotBottom - plotTop) * value) / axisMax;
                const rect =
                  barHeight > 0 ? (
                    <rect
                      key={s.name}
                      x={x}
                      y={plotBottom - barHeight}
                      width={Math.max(2, barWidth - 2)}
                      height={barHeight}
                      fill={s.color}
                    >
                      <title>{`${label} ${s.name}: ${value}`}</title>
                    </rect>
                  ) : null;
                x += barWidth;
                return rect;
              })}
              <text x={slotCenter} y={plotBottom + 14} fontSize="10" fill="#697382" textAnchor="middle">
                {label}
              </text>
            </g>
          );
        })}

        {lineSeries.map((s) => {
          const points = categories.map((_, index) => {
            const value = s.values[index] ?? 0;
            return `${plotLeft + slotWidth * (index + 0.5)},${yOf(value)}`;
          });
          return (
            <g key={s.name}>
              <polyline points={points.join(' ')} fill="none" stroke={s.color} strokeWidth="2" />
              {points.map((point, index) => {
                const [cx, cy] = point.split(',').map(Number);
                return (
                  <circle key={index} cx={cx} cy={cy} r="3.5" fill={s.color} stroke="#fff" strokeWidth="1.5">
                    <title>{`${categories[index]} ${s.name}: ${s.values[index] ?? 0}`}</title>
                  </circle>
                );
              })}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function formatTick(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function calculateAxisMax(maxValue: number): number {
  if (maxValue <= 0) return 4;
  const magnitude = 10 ** Math.floor(Math.log10(maxValue));
  for (const step of [1, 1.25, 1.5, 2, 2.5, 4, 5, 8, 10]) {
    const candidate = magnitude * step;
    if (candidate >= maxValue) return candidate;
  }
  return magnitude * 10;
}
