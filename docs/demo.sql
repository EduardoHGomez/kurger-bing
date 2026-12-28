-- Optional fictional data for a local walkthrough. Safe to run twice.
do $$
declare
    person uuid;
    app_id uuid;
    interview uuid;
    rec record;
    stamp timestamptz;
begin
  perform set_config('screening.actor','demo',true);
  for rec in select * from (values
    (1,'Ana','García López','Guadalajara','México','qualified','full-time'),
    (2,'Mateo','Ruiz Vega','Madrid','España','needs_review','weekends'),
    (3,'Valeria','Cruz','Monterrey','México','scheduled','part-time'),
    (4,'Lucas','Martín','Barcelona','España','qualified','full-time'),
    (5,'Daniela','Santos','Ciudad de México','México','qualified','part-time'),
    (6,'Nicolás','López','Valencia','España','unqualified','weekends')
  ) as v(n,first_name,last_name,city,country,outcome,hours) loop
    app_id:=('de000000-0000-4000-8000-00000000000'||rec.n)::uuid;
    if exists(select 1 from screening.applications where id=app_id) then continue; end if;
    stamp:=now()-rec.n*interval '46 minutes';
    insert into screening.candidates default values returning id into person;
    insert into screening.applications(id,candidate_id,created_at) values(app_id,person,stamp);
    insert into screening.conversations(application_id,model,created_at) values(app_id,'Sample interview',stamp) returning id into interview;
    perform set_config('screening.conversation_id',interview::text,true);
    perform set_config('screening.offset_ms','11000',true);
    update screening.application_details set first_name=rec.first_name,last_name=rec.last_name,country=rec.country,city=rec.city,
     has_license=rec.n<>6,availability=rec.hours,preferred_schedule=case when rec.n<>3 then 'morning' end,
     delivery_experience=case when rec.n<>3 then '{}'::jsonb end,start_date=case when rec.n<>3 then current_date+10 end where application_id=app_id;
    update screening.applications set stage=case rec.outcome when 'needs_review' then 'review' when 'scheduled' then 'reach_out' else 'decision' end,status=rec.outcome where id=app_id;
    update screening.conversations set ended_at=stamp+interval '40 seconds',
      confirmed_at=case when rec.n not in (2,3) then stamp+interval '38 seconds' end,
      evaluation=jsonb_build_object('disagreements',case when rec.n=2 then '["has_license"]'::jsonb else '[]'::jsonb end),
      summary=case rec.n when 2 then 'No se confirmó si la licencia sigue vigente. Revisar antes de continuar.' when 3 then 'La llamada se interrumpió antes de confirmar el turno, la experiencia y la fecha de inicio.' when 6 then 'El candidato confirmó que actualmente no tiene licencia vigente.' else 'Licencia vigente y zona de reparto cubierta. Prefiere trabajar por la mañana y no tiene experiencia previa.' end,
      transcript=jsonb_build_array(
      jsonb_build_object('ms',0,'speaker','assistant','text','Hola, soy Ana Sof, la asistente virtual de Grupo Sazón. ¿Tienes un minuto para hablar de tu solicitud?'),
      jsonb_build_object('ms',6500,'speaker','candidate','text','Sí, claro. Soy '||rec.first_name||' '||rec.last_name||' y quiero repartir en '||rec.city||', '||rec.country||'.'),
      jsonb_build_object('ms',11000,'speaker','tool','text','collect_information · first_name, last_name, city, country'),
      jsonb_build_object('ms',13000,'speaker','assistant','text','¿Tienes licencia de conducir vigente?'),
      jsonb_build_object('ms',16000,'speaker','candidate','text',case rec.n when 2 then 'Tengo licencia, pero no sé si ya venció.' when 6 then 'No, todavía no.' else 'Sí, está vigente.' end),
      jsonb_build_object('ms',19000,'speaker','assistant','text','¿Qué disponibilidad tienes?'),
      jsonb_build_object('ms',22000,'speaker','candidate','text',case rec.hours when 'weekends' then 'Fines de semana.' when 'part-time' then 'Medio tiempo.' else 'Tiempo completo.' end))
      ||case when rec.n in (2,3) then '[]'::jsonb else jsonb_build_array(
      jsonb_build_object('ms',26000,'speaker','candidate','text','Por las mañanas. No tengo experiencia y puedo empezar en diez días.'),
      jsonb_build_object('ms',32000,'speaker','assistant','text','Entonces, por las mañanas en '||rec.city||', sin experiencia y en diez días. ¿Es correcto?'),
      jsonb_build_object('ms',38000,'speaker','candidate','text','Sí, correcto.')) end where id=interview;
  end loop;
end $$;

-- A month of earlier fictional screenings, so the dashboard has something to show.
do $$
declare
    firsts text[]:=array['Sofía','Diego','Camila','Javier','Lucía','Andrés','Elena','Hugo','Paula','Iván','Carmen','Raúl','Marta','Óscar','Julia'];
    lasts text[]:=array['Hernández','Navarro','Ortiz','Molina','Castillo','Vargas','Serrano','Ibarra','Fuentes','Rojas','Medina'];
    person uuid; app_id uuid; stamp timestamptz; outcome text; f text; l text; c text; k text; lic boolean;
begin
  perform set_config('screening.actor','demo',true);
  for n in 1..64 loop
    app_id:=('de000000-0000-4000-8000-0000000001'||lpad(n::text,2,'0'))::uuid;
    if exists(select 1 from screening.applications where id=app_id) then continue; end if;
    -- The last 30 fall within the past week.
    stamp:=now()-case when n<=34 then make_interval(days=>1+(n*n*5+n*3)%29, mins=>(n*37)%400)
      else make_interval(days=>(array[0,1,1,1,1,2,2,2,2,2,3,3,3,3,4,4,4,4,4,4,5,5,5,5,5,6,6,6,6,6])[n-34], mins=>(n*37)%200) end;
    outcome:=case when n>34 and n%8=0 then 'needs_review' when n%7 in (0,3) then 'scheduled' when n%5 in (1,3) then 'unqualified' else 'qualified' end;
    f:=firsts[1+n%15]; l:=lasts[1+(n*4)%11];
    k:=case when n%2=0 then 'México' else 'España' end;
    c:=case when k='México' then (array['Guadalajara','Monterrey','Ciudad de México'])[1+n%3] else (array['Madrid','Barcelona','Valencia'])[1+n%3] end;
    lic:=outcome<>'unqualified';
    -- The first one is an earlier application from Nicolás, who applied twice.
    if n=1 then
      select candidate_id into person from screening.applications where id='de000000-0000-4000-8000-000000000006';
      f:='Nicolás'; l:='López'; c:='Valencia'; k:='España';
    else
      insert into screening.candidates(created_at) values(stamp) returning id into person;
    end if;
    insert into screening.applications(id,candidate_id,created_at) values(app_id,person,stamp);
    update screening.application_details set first_name=f,last_name=l,country=k,city=c,has_license=lic,
      availability=(array['full-time','part-time','weekends'])[1+n%3],
      preferred_schedule=case when outcome<>'scheduled' then (array['morning','evening','flexible'])[1+n%3] end,
      delivery_experience=case when outcome<>'scheduled' then '{}'::jsonb end,
      start_date=case when outcome<>'scheduled' then stamp::date+14 end where application_id=app_id;
    update screening.applications set stage=case outcome when 'needs_review' then 'review' when 'scheduled' then 'reach_out' else 'decision' end,status=outcome where id=app_id;
    -- Unfinished applications have two attempts.
    for attempt in 1..case outcome when 'scheduled' then 2 else 1 end loop
      insert into screening.conversations(application_id,model,created_at,ended_at,confirmed_at,evaluation,summary,transcript)
      values(app_id,'Sample interview',stamp+(attempt-1)*interval '3 hours',stamp+(attempt-1)*interval '3 hours'+interval '40 seconds',
        case when outcome<>'scheduled' then stamp+interval '38 seconds' end,case outcome when 'needs_review' then '{"disagreements":["has_license"]}' else '{"disagreements":[]}' end::jsonb,
        case outcome when 'scheduled' then 'La llamada se cortó antes de completar los datos.' when 'unqualified' then 'El candidato confirmó que no tiene licencia vigente.' when 'needs_review' then 'No quedó claro si la licencia sigue vigente. Revisar antes de continuar.' else 'Licencia vigente y zona de reparto cubierta. Sin experiencia previa.' end,
        jsonb_build_array(
          jsonb_build_object('ms',0,'speaker','assistant','text',case attempt when 1 then 'Hola, soy Ana Sof, la asistente virtual de Grupo Sazón. ¿Tienes un minuto para hablar de tu solicitud?' else 'Hola, '||f||', soy Ana Sof de Grupo Sazón. Se cortó la llamada. ¿Seguimos con lo que falta?' end),
          jsonb_build_object('ms',6500,'speaker','candidate','text',case attempt when 1 then 'Sí. Soy '||f||' '||l||' y quiero repartir en '||c||', '||k||'.' else 'Ahora no puedo, estoy trabajando.' end))
        ||case when attempt=2 then '[]'::jsonb else jsonb_build_array(
          jsonb_build_object('ms',11000,'speaker','tool','text','collect_information'),
          jsonb_build_object('ms',13000,'speaker','assistant','text','¿Tienes licencia de conducir vigente?'),
          jsonb_build_object('ms',16000,'speaker','candidate','text',case when outcome='needs_review' then 'Creo que sí.' when lic then 'Sí, está vigente.' else 'No, todavía no.' end),
          jsonb_build_object('ms',17000,'speaker','tool','text','verify_licence','args',jsonb_build_object('answer',case when outcome='needs_review' then 'Creo que sí.' when lic then 'Sí, está vigente.' else 'No, todavía no.' end),'result',jsonb_build_object('result',case when outcome='needs_review' then 'unclear' when lic then 'yes' else 'no' end))) end
        ||case when outcome='scheduled' then '[]'::jsonb else jsonb_build_array(
          jsonb_build_object('ms',32000,'speaker','assistant','text','Entonces, '||f||', quieres repartir en '||c||' y no tienes experiencia previa. ¿Es correcto?'),
          jsonb_build_object('ms',38000,'speaker','candidate','text','Sí, correcto.')) end);
    end loop;
  end loop;
end $$;

-- People who applied but have not been called yet.
do $$
declare
    rec record; person uuid; app_id uuid; stamp timestamptz;
begin
  perform set_config('screening.actor','demo',true);
  for rec in select * from (values
    (1,'Sergio','Molina','Valencia','España'),
    (2,'Paola','Núñez','Guadalajara','México'),
    (3,'Iván','Castro','Madrid','España'),
    (4,'Renata','Solís','Monterrey','México')
  ) as v(n,first_name,last_name,city,country) loop
    app_id:=('de000000-0000-4000-8000-00000000020'||rec.n)::uuid;
    if exists(select 1 from screening.applications where id=app_id) then continue; end if;
    stamp:=now()-rec.n*interval '9 minutes';
    insert into screening.candidates(created_at) values(stamp) returning id into person;
    insert into screening.applications(id,candidate_id,created_at) values(app_id,person,stamp);
    update screening.application_details set first_name=rec.first_name,last_name=rec.last_name,city=rec.city,country=rec.country where application_id=app_id;
  end loop;
end $$;

-- Give the sample name and city tool call its arguments and response.
update screening.conversations v set transcript=(
  select jsonb_agg(case when t->>'speaker'='tool' and t->>'text' like 'collect_information%' and not t ? 'args' then
    jsonb_build_object('ms',t->'ms','speaker','tool','text','collect_information',
      'args',jsonb_build_object('first_name',d.first_name,'last_name',d.last_name,'city',d.city,'country',d.country),
      'result','{"success": true, "saved": ["first_name", "last_name", "city", "country"]}'::jsonb)
    else t end order by i)
  from jsonb_array_elements(v.transcript) with ordinality as x(t,i))
from screening.application_details d
where d.application_id=v.application_id and v.application_id::text like 'de000000-0000-4000-8000-%'
  and jsonb_array_length(v.transcript)>0;

-- Postal codes for everyone who was called, in the answers and in what they said.
-- Triggers stay off, so an old call does not get a change dated today.
begin;
set local session_replication_role=replica;
with codes(city,code) as (values
  ('Guadalajara','44100'),('Monterrey','64000'),('Ciudad de México','06600'),
  ('Madrid','28001'),('Barcelona','08001'),('Valencia','46001')
), filled as (
  update screening.application_details d set postal_code=codes.code from codes
  where d.city=codes.city and d.postal_code is null
    and d.application_id::text like 'de000000-0000-4000-8000-%'
    and exists(select 1 from screening.conversations v where v.application_id=d.application_id)
  returning d.application_id,d.postal_code
)
update screening.conversations v set transcript=(
  select jsonb_agg(case
    when t->>'speaker'='candidate' and t->>'text' like '%quiero repartir en%' then
      jsonb_set(t,'{text}',to_jsonb(regexp_replace(t->>'text','\.$',', código postal '||f.postal_code||'.')))
    when t->>'text'='collect_information' and t->'args' ? 'city' then
      jsonb_set(jsonb_set(t,'{args,postal_code}',to_jsonb(f.postal_code)),'{result,saved}',(t#>'{result,saved}')||'["postal_code"]')
    else t end order by i)
  from jsonb_array_elements(v.transcript) with ordinality as x(t,i))
from filled f where f.application_id=v.application_id and jsonb_array_length(v.transcript)>0;
commit;

-- Invented CVs, only for sample people who do not have one. No delivery jobs, because none of them saved any.
do $$
declare
    jobs jsonb:='[
      {"role":"Auxiliar de almacén","company":"Almacenes Norvia","points":["Recepción y acomodo de mercancía","Preparación de pedidos con lector de códigos"]},
      {"role":"Ayudante de cocina","company":"Cocina La Jacaranda","points":["Preparación de ingredientes y empaquetado de comida","Limpieza y orden del área de trabajo"]},
      {"role":"Atención en sala","company":"Café Almendro","points":["Atención de mesas y cobro","Apoyo en la apertura y el cierre del local"]},
      {"role":"Atención en caja","company":"Supermercados Brisal","points":["Cobro en efectivo y con tarjeta","Arqueo de caja al final del turno"]},
      {"role":"Reposición en tienda","company":"Tiendas Monteluz","points":["Reposición de estantes y control de caducidades","Ayuda a clientes en piso de venta"]},
      {"role":"Atención en mostrador","company":"Paquetería Veloma","points":["Registro y clasificación de paquetes","Entrega en ventanilla y resolución de dudas"]},
      {"role":"Auxiliar de ferretería","company":"Ferretería El Tornillo Azul","points":["Atención a clientes y surtido de pedidos","Inventario semanal"]},
      {"role":"Auxiliar de bodega","company":"Bodega Cuatro Vientos","points":["Carga y descarga de mercancía","Registro de entradas y salidas"]}
    ]';
    profiles text[]:=array[
      'Persona puntual y responsable. Busco empezar a trabajar en reparto y aportar lo aprendido en trabajos anteriores.',
      'Me organizo bien, aprendo rápido y disfruto el trato con la gente. Quiero dar el paso al reparto a domicilio.',
      'Acostumbro cumplir horarios y trabajar en equipo. Busco un puesto de reparto con estabilidad.',
      'Trato amable y constancia en el trabajo diario. Me interesa el reparto para seguir creciendo.'];
    skills text[]:=array['Puntualidad','Trato con clientes','Trabajo en equipo','Cobro en efectivo y con terminal','Orientación en la ciudad',
      'Uso de aplicaciones móviles','Organización de pedidos','Resistencia física','Resolución de imprevistos','Control de inventario'];
    months text[]:=array['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
    rec record; job jsonb; experience jsonb; education jsonb; finish date; started date; y int; mx boolean;
begin
  for rec in
    select c.id, bool_and(d.has_license) as licence, max(d.country) as country,
      row_number() over (order by random())::int as n
    from screening.candidates c
    join screening.applications a on a.candidate_id=c.id
    join screening.application_details d on d.application_id=a.id
    where c.cv is null
    group by c.id
    having bool_and(a.id::text like 'de000000-0000-4000-8000-%')
  loop
    experience:='[]';
    finish:=date '2026-12-01'-floor(random()*4)::int*interval '1 month';
    for job in select j from jsonb_array_elements(jobs) j order by random() limit 2+floor(random()*2)::int loop
      started:=finish-(8+floor(random()*17)::int)*interval '1 month';
      experience:=experience||(job||jsonb_build_object(
        'from',months[extract(month from started)::int]||' '||extract(year from started),
        'to',case when finish=date '2026-12-01' then 'actualidad'
          else months[extract(month from finish)::int]||' '||extract(year from finish) end));
      finish:=started-(1+floor(random()*4)::int)*interval '1 month';
    end loop;

    mx:=rec.country='México';
    y:=2013+floor(random()*4)::int;
    education:=jsonb_build_array(jsonb_build_object(
      'title',case when mx then 'Preparatoria' else 'Bachillerato' end,
      'school',case when mx then 'Preparatoria Los Arcos' else 'IES Ribera Clara' end,
      'from',y::text,'to',(y+3)::text));
    if random()<0.5 then
      education:=education||jsonb_build_object(
        'title',case when mx then 'Secundaria' else 'Graduado en ESO' end,
        'school',case when mx then 'Secundaria Valle Sereno' else 'IES Monte Azul' end,
        'from',(y-3)::text,'to',y::text);
    end if;

    update screening.candidates set cv=jsonb_build_object(
      'template',(array['columns','bars','rows'])[1+rec.n%3],
      'title',experience->0->>'role',
      'profile',profiles[1+floor(random()*array_length(profiles,1))::int],
      'experience',experience,
      'education',education,
      'skills',to_jsonb(
        case when rec.licence then array['Licencia de conducir vigente'] else '{}'::text[] end
        ||array(select s from unnest(skills) s order by random() limit 4+floor(random()*3)::int)),
      'languages',case when random()<0.4 then '["Español (nativo)","Inglés (básico)"]'::jsonb else '["Español (nativo)"]'::jsonb end)
    where id=rec.id;
  end loop;
end $$;
