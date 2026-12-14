-- stopgap until `/api/unstable/derived` is retired: derived devices along with the values their index counterparts (same identifier) hold for them
-- derived values stand in where the index holds none, i.e. without a seeded index derived devices are returned as derived

-- name: GetDerivedDevicesIndexedVersion :one
-- column: derived integer
-- column: history text
-- what responses are derived from, absent until devices are derived / history is applied
select
    (
        select
            derived_at
        from
            derived_device_derivation
    ) derived,
    (
        select
            hash
        from
            history
        order by
            sequence desc
        limit 1
    ) history;

-- name: GetDerivedDevicesIndexedEffective :many
-- column: manufacturer text not null
-- column: name text
-- column: categories text
-- column: "localOperation" integer
-- * manufacturer: `v1-name` of the brand linked by `v1-brand` (aliases followed), the manufacturer as reported otherwise
-- * name: `v1-name`, null when absent
-- * categories: json array of category identifiers of `v1-categories`, null when absent
-- * localOperation: `v1-local-operation`, null when absent
select
    dd.id,
    dd.integration,
    coalesce(
        (
            select
                n.value
            from
                head_device_picker b join head_brand_text n on (
                    n.id = coalesce(
                        (
                            select
                                a.value
                            from
                                head_brand_picker a
                            where
                                a.id = b.value and
                                a.trait = 'v1-alias-of'
                        ),
                        b.value
                    ) and
                    n.trait = 'v1-name' and
                    n.language is null
                )
            where
                b.id = dd.id and
                b.trait = 'v1-brand'
        ),
        dd.manufacturer
    ) manufacturer,
    (
        select
            n.value
        from
            head_device_text n
        where
            n.id = dd.id and
            n.trait = 'v1-name' and
            n.language is null
    ) name,
    dd.model,
    dd.model_id "modelId",
    dd.count,
    dd.derived_device_id_canonical canonical,
    nullif(
        (
            select
                json_group_array(c.value)
            from (
                select
                    c.value
                from
                    head_device_picker c
                where
                    c.id = dd.id and
                    c.trait = 'v1-categories'
                order by
                    c.position
            ) c
        ),
        '[]'
    ) categories,
    (
        select
            l.value
        from
            head_device_toggle l
        where
            l.id = dd.id and
            l.trait = 'v1-local-operation'
    ) "localOperation"
from
    derived_device dd;

-- name: GetDerivedDevicesIndexedMatching :many
-- identifiers and counts of effective devices matching criteria, each criterion a json array, null when not given
-- values of index counterparts are only looked up as far as given criteria need them, rather than for every device
-- * categories match those of `v1-categories` when present (@includeCategories / @excludeCategories, descendants included), the integration otherwise (@includeCategoryIntegrations / @excludeCategoryIntegrations)
-- * connectivities match `v1-local-operation` when present (@includeConnectivities / @excludeConnectivities, operating locally being `offline`), the integration otherwise (@includeConnectivityIntegrations / @excludeConnectivityIntegrations)
-- * excluded are devices matching every exclusion given, as derived devices are
-- * @term: `like` pattern matched against manufacturer (as reported and effective), name, model and model id, null matching any
-- include: GetDerivedDevicesIndexedEffective as effective
select
    e.id,
    e.count
from
    effective e
where
    case
        -- only include non-canonical devices
        when @canonical = 0 then e.canonical is not null
        -- only include canonical devices
        when @canonical = 1 then e.canonical is null
        -- include canonical and non-canonical devices
        when @canonical is null then true
        -- include only duplicates of given canonical devices
        else e.canonical in (
            select value from json_each(@canonical)
        )
    end and
    case
        when @includeManufacturers is not null then e.manufacturer in (select value from json_each(@includeManufacturers))
        else true
    end and
    case
        when @excludeManufacturers is not null then e.manufacturer not in (select value from json_each(@excludeManufacturers))
        else true
    end and
    case
        when @includeCategories is null then true
        when e.categories is not null then exists (
            select 1 from json_each(e.categories) c where c.value in (select value from json_each(@includeCategories))
        )
        else e.integration in (select value from json_each(@includeCategoryIntegrations))
    end and
    case
        when @includeConnectivities is null then true
        when e."localOperation" is not null then iif(e."localOperation", 'offline', 'online') in (select value from json_each(@includeConnectivities))
        else e.integration in (select value from json_each(@includeConnectivityIntegrations))
    end and
    not (
        (@excludeCategories is not null or @excludeConnectivities is not null) and
        case
            when @excludeCategories is null then true
            when e.categories is not null then exists (
                select 1 from json_each(e.categories) c where c.value in (select value from json_each(@excludeCategories))
            )
            else e.integration in (select value from json_each(@excludeCategoryIntegrations))
        end and
        case
            when @excludeConnectivities is null then true
            when e."localOperation" is not null then iif(e."localOperation", 'offline', 'online') in (select value from json_each(@excludeConnectivities))
            else e.integration in (select value from json_each(@excludeConnectivityIntegrations))
        end
    ) and (
        @term is null or
        e.manufacturer like @term escape '\' or
        e.id in (
            select
                dd.id
            from
                derived_device dd
            where
                dd.manufacturer like @term escape '\' or
                (dd.model is not null and dd.model like @term escape '\') or
                (dd.model_id is not null and dd.model_id like @term escape '\')
        ) or
        (e.name is not null and e.name like @term escape '\')
    );

-- name: GetDerivedDevicesIndexed :many
-- column: manufacturer text not null
-- column: name text
-- column: categories text
-- column: "localOperation" integer
-- column: duplicates text not null
-- page of `GetDerivedDevicesIndexedMatching` at @offset of @limit, by count
-- the page is cut before values are looked up, which happens for its devices alone
-- include: GetDerivedDevicesIndexedMatching as matching
-- include: GetDerivedDevicesIndexedEffective as effective
with page as materialized (
    select
        id
    from
        matching
    order by
        count desc
    limit
        @limit
    offset
        @offset
)
select
    e.id,
    e.integration,
    e.manufacturer,
    e.name,
    e.model,
    e."modelId",
    dd.first_encountered_at "firstEncounteredAt",
    (
        select json_group_array(
            json_object(
                'version', value->'version',
                'active', value->'active',
                'firstEncounteredAt', value->'first_encountered_at'
            )
        )
        from
            json_each(dd.versions_software)
    ) "versionsSoftware",
    (
        select json_group_array(
            json_object('version', value->'version', 'firstEncounteredAt', value->'first_encountered_at')
        )
        from
            json_each(dd.versions_hardware)
    ) "versionsHardware",
    (
        select json_group_array(
            json_object('domain', value->'domain', 'originalDeviceClass', value->'original_device_class')
        )
        from
            json_each(dd.entities)
    ) entities,
    e.count,
    e.canonical,
    case
        when e.canonical is null then (
            select
                json_group_array(dd1.id)
            from
                derived_device dd1
            where
                dd1.derived_device_id_canonical = e.id
        )
        else '[]'
    end duplicates,
    e.categories,
    e."localOperation"
from
    page p
    join effective e on (
        e.id = p.id
    )
    join derived_device dd on (
        dd.id = p.id
    )
order by
    e.count desc;

-- name: GetDerivedDevicesIndexedCount :one
-- include: GetDerivedDevicesIndexedMatching as matching
select
    count(*) count
from
    matching;

-- name: GetDerivedDeviceIndexed :one
-- column: manufacturer text not null
-- column: name text
-- column: categories text
-- column: "localOperation" integer
-- column: duplicates text not null
-- include: GetDerivedDevicesIndexedEffective as effective
select
    e.id,
    e.integration,
    e.manufacturer,
    e.name,
    e.model,
    e."modelId",
    dd.first_encountered_at "firstEncounteredAt",
    (
        select json_group_array(
            json_object(
                'version', value->'version',
                'active', value->'active',
                'firstEncounteredAt', value->'first_encountered_at'
            )
        )
        from
            json_each(dd.versions_software)
    ) "versionsSoftware",
    (
        select json_group_array(
            json_object('version', value->'version', 'firstEncounteredAt', value->'first_encountered_at')
        )
        from
            json_each(dd.versions_hardware)
    ) "versionsHardware",
    (
        select json_group_array(
            json_object('domain', value->'domain', 'originalDeviceClass', value->'original_device_class')
        )
        from
            json_each(dd.entities)
    ) entities,
    e.count,
    e.canonical,
    case
        when e.canonical is null then (
            select
                json_group_array(dd1.id)
            from
                derived_device dd1
            where
                dd1.derived_device_id_canonical = e.id
        )
        else '[]'
    end duplicates,
    e.categories,
    e."localOperation"
from
    effective e join derived_device dd on (
        dd.id = e.id
    )
where
    e.id = @id;

-- name: GetDerivedDevicesIndexedFiltersCounted :many
-- column: manufacturer text not null
-- column: categories text
-- column: "localOperation" integer
-- matching devices counted by what filters are offered for
-- include: GetDerivedDevicesIndexedMatching as matching
-- include: GetDerivedDevicesIndexedEffective as effective
select
    e.manufacturer,
    e.integration,
    e.categories,
    e."localOperation",
    count(*) count
from
    matching m join effective e on (
        e.id = m.id
    )
group by
    1, 2, 3, 4;
