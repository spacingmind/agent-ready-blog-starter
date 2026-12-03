export async function runMediaGc(
  db: D1Database,
  bucket: R2Bucket,
  ttlDays = 30,
  now: Date = new Date(),
): Promise<{ deletedCount: number; deletedIds: string[] }> {
  const cutoff = new Date(now.getTime() - ttlDays * 86_400_000).toISOString();
  const { results } = await db
    .prepare(
      `SELECT id, r2_key
       FROM media
       WHERE unreferenced_since IS NOT NULL
         AND unreferenced_since <= ?1
         AND NOT EXISTS (
           SELECT 1
           FROM article_media am
           JOIN articles a ON a.id = am.article_id
           WHERE am.media_id = media.id AND a.deleted_at IS NULL
         )`,
    )
    .bind(cutoff)
    .all<{ id: string; r2_key: string }>();

  const deletedIds: string[] = [];
  for (const row of results) {
    await db.prepare("DELETE FROM media WHERE id = ?1").bind(row.id).run();
    await bucket.delete(row.r2_key);
    deletedIds.push(row.id);
  }

  return { deletedCount: deletedIds.length, deletedIds };
}
