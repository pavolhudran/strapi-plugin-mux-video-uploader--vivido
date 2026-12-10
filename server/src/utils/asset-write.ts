// Update rule (D09-3): the row carries the user who uploaded it; nobody else but an admin may change it
export const isUploader = (row: unknown, userId: number): boolean => {
  const stamped = Number((row as { uploader_user_id?: unknown } | null)?.uploader_user_id);
  return Number.isInteger(stamped) && stamped > 0 && stamped === userId;
};
