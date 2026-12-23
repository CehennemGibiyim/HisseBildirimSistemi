-- Portföy pozisyonları: her sembol için tek kayıt tutulur.
create table if not exists portfolio_positions (
  symbol text primary key,
  shares double precision not null check (shares > 0),
  cost double precision not null check (cost > 0),
  updated_at timestamptz not null default now()
);
