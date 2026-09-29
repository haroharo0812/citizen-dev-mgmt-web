import { useCallback, useEffect, useRef, useState } from 'react';
import { formatDateTime } from '@shared/dateUtil.js';
import { roleName, type TaskComment } from '@shared/types.js';
import { useApp } from '../AppContext';
import { commentApi } from '../api/client';

/**
 * タスクチャット（要件④）。
 * 投稿・編集・削除・未読区切り・自動更新に対応する。
 */
export function ChatPanel({ taskId, onChanged }: { taskId: number; onChanged?: () => void }) {
  const { user, chatRefreshSeconds } = useApp();
  const [comments, setComments] = useState<TaskComment[]>([]);
  const [body, setBody] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingBody, setEditingBody] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const lastCommentId = useRef<number>(0);

  const scrollToBottom = useCallback(() => {
    const element = listRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, []);

  const load = useCallback(
    async (markRead: boolean) => {
      if (taskId <= 0) return;
      const result = await commentApi.list(taskId);
      setComments(result.comments);
      lastCommentId.current = result.comments.at(-1)?.commentId ?? 0;
      if (markRead) {
        await commentApi.markRead(taskId);
      }
    },
    [taskId],
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    load(true)
      .catch((error: unknown) => setMessage(error instanceof Error ? error.message : String(error)))
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
          setTimeout(scrollToBottom, 0);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [load, scrollToBottom]);

  // 自動更新（他の利用者の投稿を拾う）
  useEffect(() => {
    if (chatRefreshSeconds <= 0 || taskId <= 0) return;
    const timer = window.setInterval(() => {
      commentApi
        .list(taskId)
        .then((result) => {
          const newest = result.comments.at(-1)?.commentId ?? 0;
          if (newest !== lastCommentId.current) {
            setComments(result.comments);
            lastCommentId.current = newest;
          }
        })
        .catch(() => {
          /* 自動更新の失敗は操作を妨げないため無視する */
        });
    }, chatRefreshSeconds * 1000);
    return () => window.clearInterval(timer);
  }, [chatRefreshSeconds, taskId]);

  const post = async () => {
    if (!body.trim()) return;
    try {
      const result = await commentApi.post(taskId, body);
      setComments(result.comments);
      lastCommentId.current = result.comments.at(-1)?.commentId ?? 0;
      setBody('');
      setMessage(null);
      onChanged?.();
      setTimeout(scrollToBottom, 0);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const saveEdit = async (commentId: number) => {
    try {
      await commentApi.edit(commentId, editingBody);
      setEditingId(null);
      await load(false);
      onChanged?.();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const remove = async (commentId: number) => {
    if (!window.confirm('この投稿を削除します。よろしいですか？')) return;
    try {
      await commentApi.remove(commentId);
      await load(false);
      onChanged?.();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const unreadCount = comments.filter((c) => c.isUnread).length;
  let unreadMarked = false;

  return (
    <div className="chat-panel">
      <div style={{ marginBottom: 6, fontWeight: 700, color: 'var(--header-back)' }}>
        チャット（{comments.length}件{unreadCount > 0 ? ` / 未読 ${unreadCount}件` : ''}）
      </div>

      <div className="chat-messages" ref={listRef}>
        {loading ? <div className="muted">読み込み中…</div> : null}
        {!loading && comments.length === 0 ? (
          <div className="muted">まだ投稿はありません。確認したいことや決まったことを記録してください。</div>
        ) : null}

        {comments.map((comment) => {
          const isOwn = comment.userId === user?.userId;
          const showDivider = comment.isUnread && !unreadMarked;
          if (showDivider) unreadMarked = true;

          return (
            <div key={comment.commentId}>
              {showDivider ? <div className="chat-unread-divider">───── ここから未読 ─────</div> : null}
              <div
                className={`chat-bubble${isOwn ? ' own' : ''}${comment.isSystem ? ' system' : ''}${comment.isUnread ? ' unread' : ''}`}
              >
                <div className="chat-head">
                  <span>
                    {comment.isSystem
                      ? 'システム記録'
                      : `${comment.userName}（${roleName(comment.roleCode)}${comment.departmentName ? ` / ${comment.departmentName}` : ''}）`}
                  </span>
                  <span>{formatDateTime(comment.postedAt)}</span>
                  {comment.isEdited ? <span>編集済み</span> : null}
                </div>

                {editingId === comment.commentId ? (
                  <div>
                    <textarea
                      value={editingBody}
                      onChange={(event) => setEditingBody(event.target.value)}
                      rows={3}
                      style={{ width: '100%' }}
                    />
                    <div className="chat-actions">
                      <button type="button" className="btn small primary" onClick={() => saveEdit(comment.commentId)}>
                        保存
                      </button>
                      <button type="button" className="btn small" onClick={() => setEditingId(null)}>
                        キャンセル
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="chat-body">{comment.body}</div>
                    {isOwn && !comment.isSystem ? (
                      <div className="chat-actions">
                        <button
                          type="button"
                          className="btn small"
                          onClick={() => {
                            setEditingId(comment.commentId);
                            setEditingBody(comment.body);
                          }}
                        >
                          編集
                        </button>
                        <button type="button" className="btn small danger" onClick={() => remove(comment.commentId)}>
                          削除
                        </button>
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="chat-input">
        <textarea
          value={body}
          onChange={(event) => setBody(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && event.ctrlKey) {
              event.preventDefault();
              void post();
            }
          }}
          placeholder="メッセージを入力（Ctrl+Enter で送信）"
          disabled={user?.roleCode === 'VIEWER'}
        />
        <div className="chat-input-row">
          <span className="muted" style={{ fontSize: 11 }}>
            投稿内容はタスクの関係者全員が閲覧できます。
          </span>
          <span className="spacer" style={{ marginLeft: 'auto' }} />
          <button type="button" className="btn" onClick={() => void load(true)}>
            更新
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={() => void post()}
            disabled={user?.roleCode === 'VIEWER' || !body.trim()}
          >
            送信 (Ctrl+Enter)
          </button>
        </div>
        {message ? <div className="message-line error">{message}</div> : null}
      </div>
    </div>
  );
}
