set local lock_timeout='4s';
create or replace function haydos_maintenance.align_cot_intervals() returns void
language plpgsql security invoker set search_path=pg_catalog,pg_temp as $align$
begin
 if not pg_try_advisory_xact_lock(937145,27) then return; end if;
 -- The US publication calendar is separate from the as-of dates used for positioning.
 with dates as (
 select distinct report_date, case report_date
   when date '2026-12-30' then date '2027-01-04'
   when date '2027-06-16' then date '2027-06-21'
   when date '2027-11-10' then date '2027-11-15'
   when date '2027-11-24' then date '2027-11-29'
   when date '2027-12-22' then date '2027-12-27'
   else report_date+2 end scheduled
 from public.cot_market_history_serving where report_date>=date '2026-12-14'
 ), seen as (
 select latest_report_date_seen d,min(finished_at at time zone 'America/New_York')::date first_seen
 from public.cot_sync_runs where status='success' and latest_report_date_seen>=date '2026-12-14' group by 1
 ), calendar as (
 select dates.report_date,case when first_seen=scheduled then scheduled end as published
 from dates left join seen on d=dates.report_date
 ), contributions as (
 select p.price_date,x.ccy, x.delta
 from public.cot_fx_index_prices_daily p join public.cot_fx_index_pair_map m using(pair_code)
 cross join lateral (values (m.base_ccy,ln(nullif(greatest(p.close,0),0))), (m.quote_ccy,-ln(nullif(greatest(p.close,0),0)))) x(ccy,delta)
 where m.is_active and p.close>0 and p.price_date in (select published from calendar)
 ), idx as (
 select price_date,ccy,exp(avg(delta)) px from contributions group by price_date,ccy having count(*)=7
 ), prices as (
 select h.market_code,h.report_date,c.published,h.net_noncommercial net,h.next_report_date,h.next_report_price,
 case when h.report_price_date=h.report_date then nullif(h.report_price,0) end rp,
 case when h.is_fx then i.px else mp.close end px
 from public.cot_market_history_serving h join calendar c using(report_date)
 left join idx i on i.price_date=c.published and i.ccy=h.base_ccy
 left join public.cot_market_prices_daily mp on mp.market_code=h.market_code and mp.price_date=c.published
 ), calc as (
 select *,case when rp is null or px is null then null when px>rp then 'up' when px<rp then 'down' else 'flat' end dir,
 case when rp is null or px is null then null when net=0 then 'neutral' when (px-rp)*net>0 then 'confirmation' else 'fade' end reaction
 from prices
 )
 update public.cot_market_history_serving h set release_date=c.published,
 release_price_date=case when c.px is not null then c.published end,release_price=c.px,
 reaction_move_pct=(c.px/c.rp-1)*100,reaction_direction=c.dir,reaction_type=c.reaction,
 release_to_next_report_move_pct=case when c.next_report_date>c.published then (c.next_report_price/nullif(c.px,0)-1)*100 end,
 sentiment_label=(case when c.net>0 then 'bullish' when c.net<0 then 'bearish' else 'neutral' end) ||
 (case when c.dir in ('up','down') and c.net<>0 then ' '||c.reaction else '' end)
 from calc c where h.market_code=c.market_code and h.report_date=c.report_date and
 (h.release_date is distinct from c.published or h.release_price_date is distinct from (case when c.px is not null then c.published end)
 or h.release_price is distinct from c.px or (c.next_report_date<=c.published and h.release_to_next_report_move_pct is not null));

 update public.cot_snapshot_serving s set
 weekly_change_noncommercial=h.net_noncommercial-w.net_noncommercial,
 release_date=h.release_date,release_price_date=h.release_price_date,release_price=h.release_price,
 reaction_move_pct=h.reaction_move_pct,reaction_direction=h.reaction_direction,reaction_type=h.reaction_type,sentiment_label=h.sentiment_label
 from public.cot_market_history_serving h left join public.cot_market_history_serving w
 on w.market_code=h.market_code and w.report_date=h.report_date-7
 where s.market_code=h.market_code and s.report_date=h.report_date and h.report_date>=date '2026-12-14'
 and (s.weekly_change_noncommercial is distinct from h.net_noncommercial-w.net_noncommercial
 or s.release_date is distinct from h.release_date or s.release_price is distinct from h.release_price or s.release_price_date is distinct from h.release_price_date);
end $align$;
revoke all on function haydos_maintenance.align_cot_intervals() from public,anon,authenticated;
select haydos_maintenance.align_cot_intervals();
select cron.schedule('haydos_cot_align_intervals','5 0,12 * * *','select haydos_maintenance.align_cot_intervals()');