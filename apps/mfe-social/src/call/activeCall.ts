/** Cuộc gọi đang diễn ra trên máy này (mỗi người một cuộc gọi một lúc): màn gọi đến dùng để tự từ chối khi bận. */
let active: string | null = null;
export const getActiveCall = () => active;
export const setActiveCall = (id: string | null) => {
  active = id;
};
