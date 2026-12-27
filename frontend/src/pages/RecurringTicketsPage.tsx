import { ArrowLeft, Pause, Pencil, Play, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../api/client";
import { TicketForm } from "../components/TicketForm";
import { TicketTags } from "../components/TicketTags";
import type { Category, RecurringTicket, Tag, TicketInput, TicketTemplate, User } from "../types";
import { formatYen, userPair } from "../utils/display";
import { formatRecurrence, todayInJapan } from "../utils/recurring";

type SharedFields = { users: User[]; categories: Category[]; templates: TicketTemplate[] };

function RecurringTicketEditor({ rule, users, categories, templates, onSave, onCancel }: SharedFields & {
  rule: RecurringTicket | null;
  onSave: (rule: RecurringTicket) => void;
  onCancel: () => void;
}) {
  const today = todayInJapan();
  const [frequency, setFrequency] = useState(rule?.frequency ?? "monthly");
  const [requestId] = useState(() => rule?.id ?? crypto.randomUUID());
  const [draft] = useState<TicketInput>(() => ({
    date: rule?.date ?? today,
    title: rule?.title ?? "",
    amount: rule?.amount ?? 0,
    payer_user_id: rule?.payer_user_id ?? users[0]?.id ?? "",
    ratio_f: rule?.ratio_f ?? 5,
    ratio_o: rule?.ratio_o ?? 5,
    status: "new",
    category: rule?.category ?? "その他",
    memo: rule?.memo ?? "",
    tag_ids: rule?.tag_ids ?? []
  }));

  async function save({ status, ...ticket }: TicketInput) {
    const input = { ...ticket, frequency };
    const saved = rule
      ? await api.updateRecurringTicket(rule.id, input, rule.version)
      : await api.createRecurringTicket(input, requestId);
    onSave(saved);
  }

  return (
    <main className="screen record-screen recurring-screen">
      <header className="record-head">
        <h1>{rule ? "定期登録を編集" : "新しい定期登録"}</h1>
        <p className="muted">{rule ? "変更は次に作成されるチケットから反映されます。" : "開始日以降、指定した間隔で未精算のチケットを作成します。"}</p>
        {frequency === "monthly" && <p className="hint">開始日と同じ日に登録します。その日がない月は月末に登録します。</p>}
        {frequency === "month_end" && <p className="hint">初回は開始日以降で最初の月末に登録します。</p>}
      </header>
      <TicketForm
        users={users}
        categories={categories}
        templates={templates}
        draft={draft}
        recurrence={{ frequency, onChange: setFrequency, minimumDate: !rule || rule.date >= today ? today : undefined }}
        onSubmit={save}
        onCancel={onCancel}
      />
    </main>
  );
}

export function RecurringTicketsPage({ users, categories, templates, openCreate }: SharedFields & { openCreate: () => void }) {
  const [rules, setRules] = useState<RecurringTicket[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [tagError, setTagError] = useState(false);
  const [editing, setEditing] = useState<RecurringTicket | null | undefined>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const pair = userPair(users);

  async function load() {
    setLoading(true);
    setError("");
    try {
      setRules(await api.recurringTickets());
    } catch (err) {
      setError(err instanceof Error ? err.message : "定期登録を読み込めませんでした。");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    api.tags().then(setTags).catch(() => setTagError(true));
  }, []);

  function applyRule(rule: RecurringTicket) {
    setRules((current) => [...current.filter((entry) => entry.id !== rule.id), rule].sort((a, b) =>
      Number(b.enabled) - Number(a.enabled) || a.next_date.localeCompare(b.next_date) || a.title.localeCompare(b.title, "ja")
    ));
  }

  async function changeRule(rule: RecurringTicket, remove = false) {
    if (remove && !confirm(`「${rule.title}」の定期登録を削除しますか？ 作成済みのチケットは引き続き一覧に表示されます。`)) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (remove) {
        await api.deleteRecurringTicket(rule.id, rule.version);
        setRules((current) => current.filter((entry) => entry.id !== rule.id));
        setMessage("定期登録を削除しました。");
      } else {
        const updated = await api.changeRecurringTicketStatus(rule.id, !rule.enabled, rule.version);
        applyRule(updated);
        setMessage(updated.enabled ? `再開しました。次回は ${updated.next_date} です。` : "定期登録を停止しました。");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "定期登録を更新できませんでした。");
    } finally {
      setBusy(false);
    }
  }

  if (editing !== undefined) {
    return <RecurringTicketEditor
      key={editing?.id ?? "new"}
      rule={editing}
      users={users}
      categories={categories}
      templates={templates}
      onCancel={() => setEditing(undefined)}
      onSave={(saved) => {
        applyRule(saved);
        setEditing(undefined);
        setMessage(saved.enabled ? `保存しました。次回は ${saved.next_date} です。` : "定期登録を保存しました。");
      }}
    />;
  }

  return (
    <main className="screen recurring-screen">
      <header className="top entry-page-heading">
        <h1>定期登録</h1>
        <button className="secondary" onClick={openCreate}><ArrowLeft size={16} />通常の登録</button>
      </header>
      <p className="muted">日本時間で毎時確認し、予定日に未精算のチケットを自動作成します。停止期間の分を登録したい場合は、通常の登録から追加できます。</p>
      <p className="muted">定期設定を作成したときとチケットが自動登録されたときは、LINE を連携済みの利用者に概要を送ります。</p>
      <div className="recurring-toolbar">
        <button disabled={loading || busy} onClick={() => { setError(""); setMessage(""); setEditing(null); }}><Plus size={18} />新しい定期登録</button>
        <button disabled={loading || busy} className="secondary" onClick={() => void load()}><RefreshCw size={16} />更新</button>
      </div>
      {message && <div className="success" role="status">{message}</div>}
      {error && <div className="error" role="alert">{error}</div>}
      {loading && <p className="muted" role="status">読み込み中...</p>}
      {!loading && !error && rules.length === 0 && <div className="empty-state">定期登録はまだありません。</div>}
      <div className="recurring-list">
        {rules.map((rule) => (
          <article className="recurring-card" key={rule.id}>
            <div className="recurring-card-heading">
              <h2>{rule.title}</h2>
              <strong>{formatYen(rule.amount)}</strong>
            </div>
            <p className="muted">{formatRecurrence(rule)} · {rule.category || "その他"} · 支払: {users.find((user) => user.id === rule.payer_user_id)?.name || "不明"}</p>
            <div className="recurring-dates">
              <span className={rule.enabled ? "recurring-next" : "muted"}>{rule.enabled ? `次回 ${rule.next_date}` : "停止中"}</span>
              {rule.last_generated_date && <span className="muted">前回 {rule.last_generated_date}</span>}
            </div>
            <details className="recurring-details">
              <summary>登録内容を見る</summary>
              <dl className="recurring-fields">
                <dt>開始日</dt><dd>{rule.date}</dd>
                <dt>負担比率</dt><dd>{pair.first} {rule.ratio_f * 10}% / {pair.second} {rule.ratio_o * 10}%</dd>
                <dt>タグ</dt><dd>{tagError ? "取得できませんでした" : tags.some((tag) => rule.tag_ids?.includes(tag.id))
                  ? <TicketTags tags={tags} tagIds={rule.tag_ids} /> : "なし"}</dd>
                <dt>メモ</dt><dd>{rule.memo || "なし"}</dd>
              </dl>
            </details>
            <div className="recurring-actions">
              <button disabled={loading || busy} className="secondary" onClick={() => { setError(""); setMessage(""); setEditing(rule); }} aria-label={`${rule.title}を編集`}><Pencil size={16} />編集</button>
              <button disabled={loading || busy} className="secondary" onClick={() => void changeRule(rule)} aria-label={`${rule.title}を${rule.enabled ? "停止" : "再開"}`}>
                {rule.enabled ? <><Pause size={16} />停止</> : <><Play size={16} />再開</>}
              </button>
              <button disabled={loading || busy} className="danger icon-button" onClick={() => void changeRule(rule, true)} aria-label={`${rule.title}を削除`}><Trash2 size={16} /></button>
            </div>
          </article>
        ))}
      </div>
    </main>
  );
}
