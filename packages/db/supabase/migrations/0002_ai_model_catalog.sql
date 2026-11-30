-- Models the platform knows about (for picking a cheap or capable model per task). Filled by apps/worker.
create table ai_model_catalog (
  id text primary key,                              -- OpenRouter model id, e.g. "openai/gpt-4o-mini"
  name text not null,
  pricing_prompt numeric not null,                   -- USD per prompt token
  pricing_completion numeric not null,               -- USD per completion token
  pricing_image numeric not null default 0,          -- USD per generated image (image models only)
  context_length int,
  output_modalities text[] not null default '{}',    -- includes 'image' for image-capable models
  supports_json_mode boolean not null default false, -- 'response_format' in supported_parameters
  quality_tier int not null,                         -- 1 (basic) .. 3 (frontier) — see qualityTiers.ts
  fetched_at timestamptz not null default now()
);

alter table ai_model_catalog enable row level security;

create policy "ai_model_catalog_select_any_authenticated" on ai_model_catalog
  for select
  to authenticated
  using (true);
