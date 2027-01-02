alter table public.economy_official_series
  drop constraint economy_official_series_id_check,
  add constraint economy_official_series_id_check check (id ~ '^(uk|eu|ca|au|nz|jp|ch)-[a-z0-9-]+$');
