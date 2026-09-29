import { canManageMaster, type TaskComment, type UserAccount } from '../../../shared/types.js';
import * as comments from '../repositories/commentRepository.js';

export const MAX_BODY_LENGTH = 4000;

export interface CommentResult {
  success: boolean;
  message: string;
  commentId: number;
}

/** タスクチャット（要件④）の業務ロジック。 */

/** タスクのチャットを取得し、未読フラグを設定して返す。 */
export async function getThread(taskId: number, currentUserId: number): Promise<TaskComment[]> {
  const [lastRead, list] = await Promise.all([
    comments.getLastReadCommentId(taskId, currentUserId),
    comments.getCommentsByTask(taskId),
  ]);

  return list.map((comment) => ({
    ...comment,
    isUnread: comment.userId !== currentUserId && (lastRead === null || comment.commentId > lastRead),
  }));
}

export async function postComment(
  taskId: number,
  user: UserAccount,
  body: string,
  parentCommentId: number | null = null,
): Promise<CommentResult> {
  if (!taskId || taskId <= 0) {
    return { success: false, message: 'タスクが特定できません。', commentId: 0 };
  }

  const text = (body ?? '').trimEnd();
  if (!text.trim()) {
    return { success: false, message: 'メッセージを入力してください。', commentId: 0 };
  }

  if (text.length > MAX_BODY_LENGTH) {
    return {
      success: false,
      message: `メッセージは${MAX_BODY_LENGTH}文字以内で入力してください。（現在 ${text.length} 文字）`,
      commentId: 0,
    };
  }

  if (user.roleCode === 'VIEWER') {
    return { success: false, message: '閲覧のみの利用者はチャットに投稿できません。', commentId: 0 };
  }

  const commentId = await comments.insertComment(taskId, user.userId, text, parentCommentId);
  await comments.markAsRead(taskId, user.userId);
  return { success: true, message: '投稿しました。', commentId };
}

export async function editComment(commentId: number, user: UserAccount, body: string): Promise<CommentResult> {
  const comment = await comments.getCommentById(commentId);
  if (!comment || comment.isDeleted) {
    return { success: false, message: '対象の投稿が見つかりません。', commentId: 0 };
  }

  if (comment.isSystem) {
    return { success: false, message: 'システムが自動投稿したメッセージは編集できません。', commentId: 0 };
  }

  if (comment.userId !== user.userId) {
    return { success: false, message: '自分の投稿のみ編集できます。', commentId: 0 };
  }

  const text = (body ?? '').trimEnd();
  if (!text.trim()) {
    return { success: false, message: 'メッセージを入力してください。', commentId: 0 };
  }

  if (text.length > MAX_BODY_LENGTH) {
    return { success: false, message: `メッセージは${MAX_BODY_LENGTH}文字以内で入力してください。`, commentId: 0 };
  }

  await comments.updateComment(commentId, text);
  return { success: true, message: '投稿を更新しました。', commentId };
}

export async function deleteComment(commentId: number, user: UserAccount): Promise<CommentResult> {
  const comment = await comments.getCommentById(commentId);
  if (!comment || comment.isDeleted) {
    return { success: false, message: '対象の投稿が見つかりません。', commentId: 0 };
  }

  const isOwn = comment.userId === user.userId;
  if (!isOwn && !canManageMaster(user)) {
    return { success: false, message: '自分の投稿、または管理者・推進事務局のみ削除できます。', commentId: 0 };
  }

  await comments.softDeleteComment(commentId);
  return { success: true, message: '投稿を削除しました。', commentId };
}
