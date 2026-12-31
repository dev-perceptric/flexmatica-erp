-- Tables whose columns hold numbers, dates, choices, people or ticks (docs/logic.md, section 48). Only the header knows: a cell stays text.

create function public.patch_function(p_name text, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name::regprocedure); now_ text := replace(was, p_from, p_to);
begin
  if now_ = was then raise exception 'Nothing to change in %', p_name; end if;
  execute now_;
end $$;
select public.patch_function('public.rich_clean(jsonb, int)', $a$then jsonb_build_object('colwidth', a -> 'colwidth') else '{}' end$a$, $b$then jsonb_build_object('colwidth', a -> 'colwidth') else '{}' end
      || case when t = 'tableHeader' and a ->> 'col' in ('number', 'date', 'choice', 'people', 'tick') then jsonb_build_object('col', a ->> 'col') else '{}' end
      || case when t = 'tableHeader' and a ->> 'col' = 'choice' and jsonb_typeof(a -> 'options') = 'array' then jsonb_build_object('options', (select coalesce(jsonb_agg(jsonb_build_object('name', left(c ->> 'name', 80), 'tone', case when c ->> 'tone' in ('blue', 'green', 'amber', 'red', 'violet') then c ->> 'tone' else 'gray' end) order by i), '[]') from jsonb_array_elements(a -> 'options') with ordinality y (c, i) where i <= 50 and jsonb_typeof(c) = 'object' and coalesce(c ->> 'name', '') <> '')) else '{}' end$b$);
drop function public.patch_function(text, text, text);
