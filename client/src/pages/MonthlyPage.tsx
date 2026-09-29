import { useCallback, useEffect, useState } from 'react';
import { buildCsv, MONTHLY_COLUMNS } from '@shared/csv.js';
import { monthOf, yearOf } from '@shared/dateUtil.js';
import { doneRatio } from '@shared/monthlyReport.js';
import { useApp } from '../AppContext';
import { reportApi, type MonthlyResponse } from '../api/client';
import { MonthlyChart } from '../components/charts';
import { Card, ErrorBanner, Loading } from '../components/ui';
import { downloadCsv } from '../utils/download';

/** 月別開発状況（要件③）。 */
export function MonthlyPage() {
  const { setStatus } = useApp();
  const [years, setYears] = useState<number[]>([]);
  const [year, setYear] = useState<number>(new Date().getFullYear());
  const [data, setData] = useState<MonthlyResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    reportApi
      .years()
      .then((result) => {
        setYears(result.years);
        const current = new Date().getFullYear();
        setYear(result.years.includes(current) ? current : (result.years.at(-1) ?? current));
      })
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : String(caught)));
  }, []);

  const load = useCallback(async () => {
    try {
      const result = await reportApi.monthly(year);
      setData(result);
      setError(null);
      setStatus(`月別開発状況: ${year}年の集計を表示しました。`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }, [year, setStatus]);

  useEffect(() => {
    void load();
  }, [load]);

  const exportCsv = () => {
    if (!data) return;
    downloadCsv(`月別開発状況_${data.year}.csv`, buildCsv(data.months, MONTHLY_COLUMNS));
    setStatus('CSVを出力しました。');
  };

  return (
    <div>
      <h1 className="view-title">月別開発状況</h1>
      <p className="view-desc">月ごとの起票・着手・完了・仕掛・工数と、目的別カテゴリの内訳を確認します。</p>

      <ErrorBanner message={error} />

      <div className="toolbar">
        <div className="field">
          <label>対象年</label>
          <select value={year} onChange={(event) => setYear(Number(event.target.value))}>
            {years.map((value) => (
              <option key={value} value={value}>
                {value}年
              </option>
            ))}
          </select>
        </div>
        <button type="button" className="btn" onClick={exportCsv} disabled={!data}>
          CSV出力
        </button>
        {data ? (
          <span className="count-label" style={{ fontSize: 11 }}>
            集計対象 {data.detailTaskCount} 件（アプリのサマリ行は除外）　／　基準日 {data.today}　／
            　当月の「月末仕掛・月末遅延」は基準日時点、基準日より後の月は集計対象外（－）
          </span>
        ) : null}
      </div>

      {!data ? (
        <Loading />
      ) : (
        <>
          <div className="chart-grid-2">
            <Card title="月別の件数（起票・着手・完了と月末仕掛）">
              <MonthlyChart
                categories={data.months.map((month) => `${month.month}月`)}
                series={[
                  { name: '起票', color: '#5b9bd5', values: data.months.map((m) => m.createdCount) },
                  { name: '着手', color: '#ed7d31', values: data.months.map((m) => m.startedCount) },
                  { name: '完了', color: '#548235', values: data.months.map((m) => m.completedCount) },
                  {
                    name: '月末仕掛',
                    color: '#7030a0',
                    values: data.months.map((m) => m.inProgressAtEnd),
                    kind: 'line',
                  },
                ]}
              />
            </Card>

            <Card title="月別の工数（予定は期間按分／実績は完了月に計上）">
              <MonthlyChart
                categories={data.months.map((month) => `${month.month}月`)}
                series={[
                  { name: '予定工数(h)', color: '#4472c4', values: data.months.map((m) => m.plannedHours) },
                  { name: '実績工数(h)', color: '#008a9e', values: data.months.map((m) => m.actualHours) },
                  { name: '遅延件数', color: '#dc503c', values: data.months.map((m) => m.delayedAtEnd), kind: 'line' },
                ]}
              />
            </Card>
          </div>

          <div className="chart-grid-2 bottom">
            <Card title="月別集計">
              <div className="grid-wrap" style={{ maxHeight: 400 }}>
                <table className="grid">
                  <thead>
                    <tr>
                      <th>年月</th>
                      <th className="num">起票</th>
                      <th className="num">着手</th>
                      <th className="num">完了</th>
                      <th className="num">月末仕掛</th>
                      <th className="num">月末遅延</th>
                      <th className="num">予定工数</th>
                      <th className="num">実績工数</th>
                      <th className="num">リリース</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.months.map((month) => {
                      const isCurrent = yearOf(data.today) === month.year && monthOf(data.today) === month.month;
                      return (
                        <tr key={month.month} className={isCurrent ? 'selected bold' : undefined}>
                          <td className="nowrap">
                            {month.year}年{month.month}月
                          </td>
                          <td className="num">{month.createdCount}</td>
                          <td className="num">{month.startedCount}</td>
                          <td className="num">{month.completedCount}</td>
                          <td className="num">{month.isFuture ? '－' : month.inProgressAtEnd}</td>
                          <td className={`num${!month.isFuture && month.delayedAtEnd > 0 ? ' danger-text' : ''}`}>
                            {month.isFuture ? '－' : month.delayedAtEnd}
                          </td>
                          <td className="num">{month.plannedHours}</td>
                          <td className="num">{month.actualHours}</td>
                          <td className="num">{month.releasedAppCount || ''}</td>
                        </tr>
                      );
                    })}
                    <tr className="total-row">
                      <td>合計</td>
                      <td className="num">{data.months.reduce((sum, m) => sum + m.createdCount, 0)}</td>
                      <td className="num">{data.months.reduce((sum, m) => sum + m.startedCount, 0)}</td>
                      <td className="num">{data.months.reduce((sum, m) => sum + m.completedCount, 0)}</td>
                      <td className="num" />
                      <td className="num" />
                      <td className="num">
                        {Math.round(data.months.reduce((sum, m) => sum + m.plannedHours, 0) * 10) / 10}
                      </td>
                      <td className="num">
                        {Math.round(data.months.reduce((sum, m) => sum + m.actualHours, 0) * 10) / 10}
                      </td>
                      <td className="num">{data.months.reduce((sum, m) => sum + m.releasedAppCount, 0)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </Card>

            <Card title="目的別カテゴリ × 月（予定開始月で分類）">
              <div className="grid-wrap" style={{ maxHeight: 400 }}>
                <table className="grid">
                  <thead>
                    <tr>
                      <th style={{ width: 12 }} />
                      <th>カテゴリ</th>
                      {Array.from({ length: 12 }, (_, index) => (
                        <th key={index} className="num" style={{ width: 28 }}>
                          {index + 1}
                        </th>
                      ))}
                      <th className="num">合計</th>
                      <th className="num">完了率</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.categories.map((category) => (
                      <tr key={category.categoryId}>
                        <td>
                          <span className="category-mark" style={{ background: category.colorHex }} />
                        </td>
                        <td className="nowrap">{category.categoryName}</td>
                        {Array.from({ length: 12 }, (_, index) => (
                          <td key={index} className="num">
                            {category.monthlyCounts[index + 1] || ''}
                          </td>
                        ))}
                        <td className="num bold">{category.totalCount}</td>
                        <td className="num">{doneRatio(category)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
