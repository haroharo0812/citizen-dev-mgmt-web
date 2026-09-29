import type { Category, Department, PlatformItem, RoleCode, StatusKind, TaskStatusDef, UserAccount } from '../../../shared/types.js';
import { bool, execute, num, numOrNull, query, queryOne, queryScalar, str, strOrNull } from '../db/pool.js';

/** マスタ（部署・利用者・カテゴリ・プラットフォーム・状態）の読み書き。 */

export async function getDepartments(includeInactive = false): Promise<Department[]> {
  const rows = await query(
    `SELECT department_id, department_code, department_name, display_order, is_active
     FROM dbo.m_department
     WHERE (@includeInactive = 1 OR is_active = 1)
     ORDER BY display_order, department_id;`,
    { includeInactive },
  );
  return rows.map((r) => ({
    departmentId: num(r.department_id),
    departmentCode: str(r.department_code),
    departmentName: str(r.department_name),
    displayOrder: num(r.display_order),
    isActive: bool(r.is_active),
  }));
}

const USER_SELECT = `
SELECT u.user_id, u.login_id, u.user_name, u.department_id,
       ISNULL(d.department_name, N'') AS department_name,
       u.email, u.role_code, u.is_active
FROM dbo.m_user u
LEFT JOIN dbo.m_department d ON d.department_id = u.department_id`;

function mapUser(row: Record<string, unknown>): UserAccount {
  return {
    userId: num(row.user_id),
    loginId: str(row.login_id),
    userName: str(row.user_name),
    departmentId: numOrNull(row.department_id),
    departmentName: str(row.department_name),
    email: strOrNull(row.email),
    roleCode: str(row.role_code, 'VIEWER') as RoleCode,
    isActive: bool(row.is_active),
  };
}

export async function getUsers(includeInactive = false): Promise<UserAccount[]> {
  const rows = await query(`${USER_SELECT} WHERE (@includeInactive = 1 OR u.is_active = 1) ORDER BY u.user_id;`, {
    includeInactive,
  });
  return rows.map(mapUser);
}

export async function getUser(userId: number): Promise<UserAccount | null> {
  const row = await queryOne(`${USER_SELECT} WHERE u.user_id = @userId;`, { userId });
  return row ? mapUser(row) : null;
}

export async function getUserByLogin(loginId: string): Promise<UserAccount | null> {
  const row = await queryOne(`${USER_SELECT} WHERE u.login_id = @loginId;`, { loginId });
  return row ? mapUser(row) : null;
}

/** ログイン認証用にハッシュとソルトを取得する。 */
export async function getPasswordInfo(
  loginId: string,
): Promise<{ hash: string | null; salt: string | null; isActive: boolean } | null> {
  const row = await queryOne(
    'SELECT password_hash, password_salt, is_active FROM dbo.m_user WHERE login_id = @loginId;',
    { loginId },
  );
  if (!row) return null;
  return { hash: strOrNull(row.password_hash), salt: strOrNull(row.password_salt), isActive: bool(row.is_active) };
}

export async function updatePassword(userId: number, hash: string, salt: string): Promise<void> {
  await execute(
    `UPDATE dbo.m_user SET password_hash = @hash, password_salt = @salt, updated_at = SYSDATETIME()
     WHERE user_id = @userId;`,
    { userId, hash, salt },
  );
}

export async function saveUser(user: UserAccount): Promise<number> {
  if (user.userId === 0) {
    const id = await queryScalar<number>(
      `INSERT INTO dbo.m_user(login_id, user_name, department_id, email, role_code, is_active)
       OUTPUT INSERTED.user_id
       VALUES(@loginId, @userName, @departmentId, @email, @roleCode, @isActive);`,
      {
        loginId: user.loginId,
        userName: user.userName,
        departmentId: user.departmentId,
        email: user.email,
        roleCode: user.roleCode,
        isActive: user.isActive,
      },
    );
    return num(id);
  }

  await execute(
    `UPDATE dbo.m_user
     SET login_id = @loginId, user_name = @userName, department_id = @departmentId,
         email = @email, role_code = @roleCode, is_active = @isActive, updated_at = SYSDATETIME()
     WHERE user_id = @userId;`,
    {
      userId: user.userId,
      loginId: user.loginId,
      userName: user.userName,
      departmentId: user.departmentId,
      email: user.email,
      roleCode: user.roleCode,
      isActive: user.isActive,
    },
  );
  return user.userId;
}

const CATEGORY_SELECT = `
SELECT category_id, category_code, category_name, purpose_note, color_hex, display_order, is_active
FROM dbo.m_category`;

function mapCategory(row: Record<string, unknown>): Category {
  return {
    categoryId: num(row.category_id),
    categoryCode: str(row.category_code),
    categoryName: str(row.category_name),
    purposeNote: strOrNull(row.purpose_note),
    colorHex: str(row.color_hex, '#4A7EBB'),
    displayOrder: num(row.display_order),
    isActive: bool(row.is_active),
    ...(row.usage_count === undefined ? {} : { usageCount: num(row.usage_count) }),
  };
}

export async function getCategories(includeInactive = false): Promise<Category[]> {
  const rows = await query(
    `${CATEGORY_SELECT} WHERE (@includeInactive = 1 OR is_active = 1) ORDER BY display_order, category_id;`,
    { includeInactive },
  );
  return rows.map(mapCategory);
}

/** マスタ管理画面用に使用件数付きで取得する。 */
export async function getCategoriesWithUsage(): Promise<Category[]> {
  const rows = await query(`
SELECT c.category_id, c.category_code, c.category_name, c.purpose_note, c.color_hex, c.display_order, c.is_active,
       (SELECT COUNT(*) FROM dbo.t_task t WHERE t.category_id = c.category_id AND t.is_deleted = 0)
     + (SELECT COUNT(*) FROM dbo.t_app a WHERE a.category_id = c.category_id) AS usage_count
FROM dbo.m_category c
ORDER BY c.display_order, c.category_id;`);
  return rows.map(mapCategory);
}

export async function getCategory(categoryId: number): Promise<Category | null> {
  const row = await queryOne(`${CATEGORY_SELECT} WHERE category_id = @categoryId;`, { categoryId });
  return row ? mapCategory(row) : null;
}

export async function saveCategory(category: Category): Promise<number> {
  if (category.categoryId === 0) {
    const id = await queryScalar<number>(
      `INSERT INTO dbo.m_category(category_code, category_name, purpose_note, color_hex, display_order, is_active)
       OUTPUT INSERTED.category_id
       VALUES(@categoryCode, @categoryName, @purposeNote, @colorHex, @displayOrder, @isActive);`,
      {
        categoryCode: category.categoryCode,
        categoryName: category.categoryName,
        purposeNote: category.purposeNote,
        colorHex: category.colorHex,
        displayOrder: category.displayOrder,
        isActive: category.isActive,
      },
    );
    return num(id);
  }

  await execute(
    `UPDATE dbo.m_category
     SET category_code = @categoryCode, category_name = @categoryName, purpose_note = @purposeNote,
         color_hex = @colorHex, display_order = @displayOrder, is_active = @isActive, updated_at = SYSDATETIME()
     WHERE category_id = @categoryId;`,
    {
      categoryId: category.categoryId,
      categoryCode: category.categoryCode,
      categoryName: category.categoryName,
      purposeNote: category.purposeNote,
      colorHex: category.colorHex,
      displayOrder: category.displayOrder,
      isActive: category.isActive,
    },
  );
  return category.categoryId;
}

/** カテゴリが使用中（タスク・アプリから参照されている）件数。 */
export async function countCategoryUsage(categoryId: number): Promise<number> {
  const count = await queryScalar<number>(
    `SELECT (SELECT COUNT(*) FROM dbo.t_task WHERE category_id = @categoryId AND is_deleted = 0)
          + (SELECT COUNT(*) FROM dbo.t_app  WHERE category_id = @categoryId);`,
    { categoryId },
  );
  return num(count);
}

export async function getPlatforms(includeInactive = false): Promise<PlatformItem[]> {
  const rows = await query(
    `SELECT platform_id, platform_code, platform_name, vendor_name, display_order, is_active
     FROM dbo.m_platform
     WHERE (@includeInactive = 1 OR is_active = 1)
     ORDER BY display_order, platform_id;`,
    { includeInactive },
  );
  return rows.map((r) => ({
    platformId: num(r.platform_id),
    platformCode: str(r.platform_code),
    platformName: str(r.platform_name),
    vendorName: strOrNull(r.vendor_name),
    displayOrder: num(r.display_order),
    isActive: bool(r.is_active),
  }));
}

export async function getStatuses(includeInactive = false): Promise<TaskStatusDef[]> {
  const rows = await query(
    `SELECT status_id, status_code, status_name, status_kind, color_hex, display_order, is_active
     FROM dbo.m_status
     WHERE (@includeInactive = 1 OR is_active = 1)
     ORDER BY display_order, status_id;`,
    { includeInactive },
  );
  return rows.map((r) => ({
    statusId: num(r.status_id),
    statusCode: str(r.status_code),
    statusName: str(r.status_name),
    statusKind: str(r.status_kind, 'NOT_STARTED') as StatusKind,
    colorHex: str(r.color_hex, '#808080'),
    displayOrder: num(r.display_order),
    isActive: bool(r.is_active),
  }));
}
