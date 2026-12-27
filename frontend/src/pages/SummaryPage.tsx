import { ChevronDown, ChevronLeft, ChevronRight, Save, SlidersHorizontal } from "lucide-react";
import { useEffect, useId, useMemo, useState, type CSSProperties } from "react";
import { api } from "../api/client";
import { ShareBar } from "../components/ShareBar";
import { CategoryIcon, categoryForName } from "../components/CategoryIcon";
import { TagMultiSelect } from "../components/TagMultiSelect";
import { TicketCard } from "../components/TicketCard";
import type { AppSettings, Category, MonthlySettlement, Summary, Tag, Ticket, User } from "../types";
import { formatYen } from "../utils/display";
import { addMonths, currentPeriod, monthLabel } from "../utils/period";
import { swipeDirection, type TouchPoint } from "../utils/swipe";

type SummaryMode = "month" | "year" | "all";
type CategorySummary = {
  name: string;
  amount: number;
  ratioF: number;
  ratioO: number;
  shareF: number;
  shareO: number;
  color: string;
  category?: Category;
  tickets: Ticket[];
};

const fallbackColors = ["#ef476f", "#ffd166", "#2ec4b6", "#8376ff", "#ff8f70", "#5fb0ff"];
const emptyTickets: Ticket[] = [];

function normalizeToTen(first: number, second: number) {
  const total = first + second;
  if (!total) return { first: 5, second: 5 };
  const normalizedFirst = Math.round((first / total) * 10 * 10) / 10;
  return { first: normalizedFirst, second: Math.round((10 - normalizedFirst) * 10) / 10 };
}

function CategorySummaryRow({
  row,
  users,
  categories,
  tags,
  expanded,
  onToggle,
  openDetail
}: {
  row: CategorySummary;
  users: User[];
  categories: Category[];
  tags: Tag[];
  expanded: boolean;
  onToggle: () => void;
  openDetail: (id: string) => void;
}) {
  const ticketsId = useId();
  const normalized = normalizeToTen(row.ratioF, row.ratioO);
  return (
    <article className="category-row">
      <button className="category-row-toggle" aria-expanded={expanded} aria-controls={ticketsId} onClick={onToggle}>
        <span className="category-row-title">
          <CategoryIcon category={row.category} />
          <strong>{row.name}</strong>
          <span className="category-row-count">{row.tickets.length}件</span>
        </span>
        <b>{formatYen(row.amount)}</b>
        <ChevronDown className="category-row-chevron" size={16} aria-hidden="true" />
      </button>
      <ShareBar users={users} ratioF={normalized.first} ratioO={normalized.second} amountF={row.shareF} amountO={row.shareO} compact percent />
      <div id={ticketsId} className="category-ticket-list" hidden={!expanded}>
        {expanded && row.tickets.map((ticket) => (
          <TicketCard key={ticket.id} ticket={ticket} users={users} categories={categories} tags={tags} onClick={() => openDetail(ticket.id)} />
        ))}
      </div>
    </article>
  );
}

export function SummaryPage({ users, categories, settings, active, openDetail }: {
  users: User[];
  categories: Category[];
  settings: AppSettings;
  active: boolean;
  openDetail: (id: string) => void;
}) {
  const [mode, setMode] = useState<SummaryMode>("month");
  const [baseMonth, setBaseMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [category, setCategory] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [tags, setTags] = useState<Tag[]>([]);
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [result, setResult] = useState<{ query: string; summary: Summary; tickets: Ticket[] }>();
  const [expandedCategory, setExpandedCategory] = useState<{ query: string; name: string }>();
  const [monthly, setMonthly] = useState<MonthlySettlement | null>(null);
  const [loadError, setLoadError] = useState("");
  const [message, setMessage] = useState("");
  const [touchStart, setTouchStart] = useState<TouchPoint | null>(null);

  const period = mode === "month"
    ? currentPeriod(settings.closing_day, baseMonth)
    : mode === "all" ? { from: "0001-01-01", to: "9999-12-31", key: "all" }
    : { from: `${baseMonth.getFullYear()}-01-01`, to: `${baseMonth.getFullYear()}-12-31`, key: `${baseMonth.getFullYear()}` };
  const periodKey = period.to.slice(0, 7);
  const params = new URLSearchParams({ from: period.from, to: period.to });
  if (category) params.set("category", category);
  if (tagIds.length) params.set("tag_ids", tagIds.join(","));
  const query = params.toString();
  const current = result?.query === query ? result : undefined;
  const summary = current?.summary;
  const tickets = current?.tickets ?? emptyTickets;

  useEffect(() => { api.tags().then(setTags).catch(() => setLoadError("タグの取得に失敗しました。")); }, []);

  useEffect(() => {
    if (!active) return;
    let canceled = false;
    setLoadError("");
    Promise.all([
      api.summary(period.from, period.to, "new,settled", category, tagIds),
      api.tickets(`?${query}`)
    ]).then(([summaryRow, ticketRows]) => {
      if (!canceled) setResult({ query, summary: summaryRow, tickets: ticketRows.filter((ticket) => ticket.status !== "canceled") });
    }).catch((error: Error) => {
      if (!canceled) setLoadError(error.message);
    });
    return () => { canceled = true; };
  }, [active, query, period.from, period.to, category, tagIds]);

  useEffect(() => {
    setMonthly(null);
    if (mode !== "month") return;
    let canceled = false;
    api.monthlySettlement(periodKey).then((row) => {
      if (!canceled) setMonthly({ ...row, status: row.status === "settled" ? "settled" : "new" });
    }).catch((error: Error) => {
      if (!canceled) setLoadError(error.message);
    });
    return () => { canceled = true; };
  }, [mode, periodKey]);

  const categoryRows = useMemo(() => {
    const map = new Map<string, CategorySummary>();
    for (const ticket of tickets) {
      const name = ticket.category || "その他";
      const categoryRow = categoryForName(categories, name);
      const color = ticket.category ? categoryRow?.color || fallbackColors[map.size % fallbackColors.length] : "#9aa3a8";
      const current: CategorySummary = map.get(name) || { name, amount: 0, ratioF: 0, ratioO: 0, shareF: 0, shareO: 0, color, category: categoryRow, tickets: [] };
      current.amount += ticket.amount;
      current.ratioF += ticket.ratio_f;
      current.ratioO += ticket.ratio_o;
      current.shareF += ticket.share_f;
      current.shareO += ticket.share_o;
      current.tickets.push(ticket);
      map.set(name, current);
    }
    return [...map.values()].sort((a, b) => b.amount - a.amount);
  }, [categories, tickets]);

  const pieStyle = useMemo(() => {
    const total = categoryRows.reduce((sum, row) => sum + row.amount, 0);
    if (!total) return { background: "#f4fbf7" };
    let cursor = 0;
    const stops = categoryRows.map((row) => {
      const start = cursor;
      cursor += (row.amount / total) * 100;
      return `${row.color} ${start}% ${cursor}%`;
    });
    return { background: `conic-gradient(${stops.join(", ")})` };
  }, [categoryRows]);

  const chartIcons = useMemo(() => {
    const total = categoryRows.reduce((sum, row) => sum + row.amount, 0);
    if (!total) return [];
    let cursor = 0;
    return categoryRows.flatMap((row) => {
      const share = row.amount / total;
      const middle = cursor + share / 2;
      cursor += share;
      if (share < 0.055) return [];
      const angle = middle * Math.PI * 2 - Math.PI / 2;
      return [{ ...row, left: 50 + Math.cos(angle) * 32, top: 50 + Math.sin(angle) * 32 }];
    }).slice(0, 7);
  }, [categoryRows]);

  const monthlyRows = useMemo(() => {
    const rows = Array.from({ length: 12 }, (_, index) => ({
      month: index + 1,
      amount: 0
    }));
    for (const ticket of tickets) {
      const month = Number(ticket.date.slice(5, 7));
      if (month >= 1 && month <= 12) rows[month - 1].amount += ticket.amount;
    }
    const max = Math.max(...rows.map((row) => row.amount), 1);
    return rows.map((row) => ({ ...row, percent: (row.amount / max) * 100 }));
  }, [tickets]);

  const totalRatio = summary ? normalizeToTen(summary.share_f, summary.share_o) : null;

  async function saveMonthly() {
    if (!monthly) return;
    const saved = await api.updateMonthlySettlement(periodKey, {
      status: monthly.status,
      memo: monthly.memo,
      closing_day: settings.closing_day
    });
    setMonthly({ ...saved, status: saved.status === "settled" ? "settled" : "new" });
    setMessage("月次メモを保存しました。");
  }

  function move(diff: number) {
    if (mode === "all") return;
    setBaseMonth(mode === "month" ? addMonths(baseMonth, diff) : new Date(baseMonth.getFullYear() + diff, 0, 1));
  }

  function handleTouchEnd(point: TouchPoint) {
    const direction = swipeDirection(touchStart, point);
    if (direction) move(direction);
    setTouchStart(null);
  }

  return (
    <main className="screen ledger-screen" onTouchStart={(e) => setTouchStart({ x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY })} onTouchEnd={(e) => handleTouchEnd({ x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY })}>
      <div className="summary-tabs summary-period-tabs">
        <button className={mode === "month" ? "on" : ""} onClick={() => setMode("month")}>月次</button>
        <button className={mode === "year" ? "on" : ""} onClick={() => setMode("year")}>年次</button>
        <button className={mode === "all" ? "on" : ""} onClick={() => setMode("all")}>全期間</button>
      </div>
      <header className="month-switch">
        <button className="ghost-icon" disabled={mode === "all"} onClick={() => move(-1)}><ChevronLeft /></button>
        <strong>{mode === "all" ? "全期間" : mode === "month" ? monthLabel(baseMonth) : `${baseMonth.getFullYear()}年`}</strong>
        <button className="ghost-icon" disabled={mode === "all"} onClick={() => move(1)}><ChevronRight /></button>
      </header>
      <button className="secondary filter-toggle" aria-expanded={showFilters} aria-controls="summary-filters" onClick={() => setShowFilters(!showFilters)}><SlidersHorizontal size={18} />フィルター{(category || tagIds.length) ? "（適用中）" : ""}</button>
      {showFilters && <section id="summary-filters" className="calendar-filter-panel">
      <select aria-label="カテゴリ" className="calendar-category" value={category} onChange={(e) => setCategory(e.target.value)}>
        <option value="">全カテゴリ</option>
        {categories.map((row) => <option key={row.id} value={row.name}>{row.name}</option>)}
      </select>

      <TagMultiSelect tags={tags} selected={tagIds} onChange={setTagIds} label="タグ（いずれかを含む）" />
      </section>}
      <section className="summary-visual summary-visual-premium">
        <div className="donut-wrap">
          <div className="donut" style={pieStyle}>
            <div className="donut-icons">
              {chartIcons.map((row) => (
                <span key={row.name} className="donut-icon-position" style={{ "--icon-left": `${row.left}%`, "--icon-top": `${row.top}%` } as CSSProperties}>
                  <CategoryIcon category={row.category} size={16} />
                </span>
              ))}
            </div>
          </div>
        </div>
        <div className="summary-total">
          <span>支出合計</span>
          <strong>{formatYen(summary?.total_amount || 0)}</strong>
          <div className="summary-counts"><small>チケット {summary?.ticket_count || 0}件</small><small>{categoryRows.length}カテゴリ</small></div>
        </div>
      </section>
      {totalRatio && <div className="summary-burden"><ShareBar users={users} ratioF={totalRatio.first} ratioO={totalRatio.second} amountF={summary?.share_f} amountO={summary?.share_o} percent /></div>}

      {mode === "year" && (
        <section className="year-bar-panel">
          {monthlyRows.map((row) => (
            <div key={row.month} className="month-bar-row">
              <span>{row.month}月</span>
              <div><i style={{ width: `${row.percent}%` }} /></div>
              <strong>{formatYen(row.amount)}</strong>
            </div>
          ))}
        </section>
      )}

      <section className="category-breakdown">
        {categoryRows.map((row) => {
          const expanded = expandedCategory?.query === query && expandedCategory.name === row.name;
          return (
            <CategorySummaryRow
              key={row.name}
              row={row}
              users={users}
              categories={categories}
              tags={tags}
              expanded={expanded}
              onToggle={() => setExpandedCategory(expanded ? undefined : { query, name: row.name })}
              openDetail={openDetail}
            />
          );
        })}
        {current && categoryRows.length === 0 && <div className="empty-state">対象期間のチケットはありません。</div>}
        {!current && !loadError && <div className="empty-state" role="status">読み込み中...</div>}
      </section>

      {monthly && (
        <section className="monthly-panel note-panel">
          <div><strong>{periodKey} 月次メモ</strong><span className="muted">締め日: {settings.closing_day}日</span></div>
          <textarea value={monthly.memo} onChange={(e) => setMonthly({ ...monthly, memo: e.target.value })} placeholder="自由メモ" />
          <button onClick={saveMonthly}><Save size={18} />保存</button>
        </section>
      )}
      {loadError && <div className="error" role="alert">{loadError}</div>}
      {message && <div className="success">{message}</div>}
    </main>
  );
}
