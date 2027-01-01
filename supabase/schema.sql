-- ==========================================================================
-- BillChung — Supabase Database Schema (Miễn phí trên Free Tier)
-- Chạy toàn bộ file này trong Supabase Dashboard -> SQL Editor -> Run
-- ==========================================================================

-- 1. Bảng lưu trạng thái hiện tại của từng phòng / nhóm chi tiêu
create table if not exists public.billchung_rooms (
  room_code text primary key,
  group_name text not null,
  data jsonb not null,
  member_count int not null default 0,
  expense_count int not null default 0,
  total_spent bigint not null default 0,
  updated_by text default 'Ẩn danh',
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- 2. Bảng lưu lịch sử phiên bản (audit snapshot) của mọi lần cập nhật bill
create table if not exists public.billchung_history (
  id bigserial primary key,
  room_code text not null references public.billchung_rooms(room_code) on delete cascade,
  summary text not null default 'Cập nhật dữ liệu nhóm',
  updated_by text default 'Ẩn danh',
  expense_count int not null default 0,
  total_spent bigint not null default 0,
  snapshot jsonb not null,
  saved_at timestamptz not null default now()
);

create index if not exists idx_billchung_history_room_time
  on public.billchung_history (room_code, saved_at desc);

-- 3. Tự động cập nhật updated_at
create or replace function public.billchung_touch_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists trg_billchung_rooms_touch on public.billchung_rooms;
create trigger trg_billchung_rooms_touch
  before update on public.billchung_rooms
  for each row execute function public.billchung_touch_updated_at();

-- 4. Bật Row Level Security (RLS)
-- Lưu ý: Mô hình chia sẻ nhanh theo mã phòng bí mật (như Splitwise/Spliit link).
-- Ai có đúng room_code đều có thể xem và cập nhật nhóm đó.
alter table public.billchung_rooms enable row level security;
alter table public.billchung_history enable row level security;

drop policy if exists "rooms_select_all" on public.billchung_rooms;
drop policy if exists "rooms_insert_all" on public.billchung_rooms;
drop policy if exists "rooms_update_all" on public.billchung_rooms;

create policy "rooms_select_all" on public.billchung_rooms for select using (true);
create policy "rooms_insert_all" on public.billchung_rooms for insert with check (char_length(room_code) >= 4);
create policy "rooms_update_all" on public.billchung_rooms for update using (char_length(room_code) >= 4);

drop policy if exists "history_select_all" on public.billchung_history;
drop policy if exists "history_insert_all" on public.billchung_history;

create policy "history_select_all" on public.billchung_history for select using (true);
create policy "history_insert_all" on public.billchung_history for insert with check (char_length(room_code) >= 4);

-- 5. Cho phép Realtime (tuỳ chọn)
do $$
begin
  alter publication supabase_realtime add table public.billchung_rooms;
exception when duplicate_object then
  null;
end $$;
