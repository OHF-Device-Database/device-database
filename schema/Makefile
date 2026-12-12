.PHONY: build clean

EPHEMERAL_DIR := .ephemeral
EPHEMERAL_DIR_HA_CORE := $(EPHEMERAL_DIR)/ha-core
EPHEMERAL_DIR_CONNECTEDHOMEIP := $(EPHEMERAL_DIR)/connectedhomeip

BUILD_DIR := out
BUILD_DIR_TYPESCRIPT := $(BUILD_DIR)/typescript

BUILD_OUT_BUNDLE := $(BUILD_DIR)/bundle.yaml

BUILD_OUT_SCHEMA_JSON := $(BUILD_DIR)/schema.json
BUILD_OUT_SCHEMA_TYPESCRIPT := $(BUILD_DIR_TYPESCRIPT)/schema.ts

BUILD_OUT_CATEGORIZATION_INTEGRATION := $(BUILD_DIR)/categorized-integrations.json
BUILD_OUT_CATEGORIZATION_SPEC := $(BUILD_DIR)/categorization.yaml
BUILD_OUT_CATEGORIZATION_CATEGORIES_TYPESCRIPT := $(BUILD_DIR_TYPESCRIPT)/categories.ts
BUILD_OUT_CATEGORIZATION_HA_CATEGORY := $(BUILD_DIR)/ha-categories.json

BUILD_OUT_MATTER_DEVICE_TYPE := $(BUILD_DIR)/matter-device-types.json

BUILD_OUT := $(BUILD_OUT_BUNDLE) $(BUILD_OUT_SCHEMA_JSON) $(BUILD_OUT_SCHEMA_TYPESCRIPT) $(BUILD_OUT_CATEGORIZATION_INTEGRATION) $(BUILD_OUT_CATEGORIZATION_CATEGORIES_TYPESCRIPT) $(BUILD_OUT_CATEGORIZATION_HA_CATEGORY) $(BUILD_OUT_MATTER_DEVICE_TYPE)

BUILD_IN_BUNDLE_MAIN := spec/main.yaml
BUILD_IN_BUNDLE := $(BUILD_IN_BUNDLE_MAIN) $(shell find -L spec -type f ! -path '$(BUILD_IN_BUNDLE_MAIN)') $(BUILD_OUT_CATEGORIZATION_SPEC) src/spec/bundle.ts

BUILD_IN_SCHEMA_TYPESCRIPT := $(BUILD_OUT_BUNDLE) src/spec/typescript.ts

BUILD_IN_CATEGORIZATION_CATEGORIES := categorization/categories.json

BUILD_IN_CATEGORIZATION_INTEGRATION := $(BUILD_IN_CATEGORIZATION_CATEGORIES) src/categorization/integration.ts src/categorization/ha-category-filter.ts
BUILD_IN_CATEGORIZATION_SPEC := $(BUILD_IN_CATEGORIZATION_CATEGORIES) src/categorization/spec.ts
BUILD_IN_CATEGORIZATION_HA_CATEGORY := src/categorization/ha-category.ts src/categorization/ha-category-filter.ts

BUILD_IN_MATTER_DEVICE_TYPE := src/matter/device-type.ts

build: $(BUILD_OUT)

$(EPHEMERAL_DIR):
	mkdir $(EPHEMERAL_DIR)

$(EPHEMERAL_DIR_HA_CORE): | $(EPHEMERAL_DIR)
	git clone --depth=1 --filter=blob:none --sparse https://github.com/home-assistant/core.git '$(EPHEMERAL_DIR_HA_CORE)'
	cd '$(EPHEMERAL_DIR_HA_CORE)'; git sparse-checkout set homeassistant/components homeassistant/generated

$(EPHEMERAL_DIR_CONNECTEDHOMEIP): | $(EPHEMERAL_DIR)
	git clone --depth=1 --filter=blob:none --sparse https://github.com/project-chip/connectedhomeip.git '$(EPHEMERAL_DIR_CONNECTEDHOMEIP)'
	cd '$(EPHEMERAL_DIR_CONNECTEDHOMEIP)'; git sparse-checkout set data_model

$(BUILD_OUT_CATEGORIZATION_INTEGRATION): $(EPHEMERAL_DIR_HA_CORE) $(BUILD_IN_CATEGORIZATION_INTEGRATION) $(wildcard $(EPHEMERAL_DIR_HA_CORE)/homeassistant/components/*/manifest.json) | $(BUILD_DIR)
	@node src/categorization/integration.ts \
		--categories-file '$(BUILD_IN_CATEGORIZATION_CATEGORIES)' \
		--core-directory '$(EPHEMERAL_DIR_HA_CORE)' \
		--out '$(BUILD_OUT_CATEGORIZATION_INTEGRATION)'

$(BUILD_OUT_CATEGORIZATION_HA_CATEGORY): $(EPHEMERAL_DIR_HA_CORE) $(BUILD_IN_CATEGORIZATION_HA_CATEGORY) $(wildcard $(EPHEMERAL_DIR_HA_CORE)/homeassistant/generated/integration_categories.json) | $(BUILD_DIR)
	@node src/categorization/ha-category.ts \
		--core-directory '$(EPHEMERAL_DIR_HA_CORE)' \
		--out '$(BUILD_OUT_CATEGORIZATION_HA_CATEGORY)'

$(BUILD_OUT_MATTER_DEVICE_TYPE): $(EPHEMERAL_DIR_CONNECTEDHOMEIP) $(BUILD_IN_MATTER_DEVICE_TYPE) $(wildcard $(EPHEMERAL_DIR_CONNECTEDHOMEIP)/data_model/*/device_types/*.xml) | $(BUILD_DIR)
	@node src/matter/device-type.ts \
		--connectedhomeip-directory '$(EPHEMERAL_DIR_CONNECTEDHOMEIP)' \
		--out '$(BUILD_OUT_MATTER_DEVICE_TYPE)'

$(BUILD_OUT_CATEGORIZATION_SPEC): $(BUILD_IN_CATEGORIZATION_SPEC) | $(BUILD_DIR)
	@node src/categorization/spec.ts \
		--categories-file '$(BUILD_IN_CATEGORIZATION_CATEGORIES)' \
		--out '$(BUILD_OUT_CATEGORIZATION_SPEC)'

$(BUILD_OUT_CATEGORIZATION_CATEGORIES_TYPESCRIPT): $(BUILD_IN_CATEGORIZATION_SPEC) | $(BUILD_DIR_TYPESCRIPT)
	@node src/categorization/typescript/categories.ts \
		--categories-file '$(BUILD_IN_CATEGORIZATION_CATEGORIES)' \
		--out '$(BUILD_OUT_CATEGORIZATION_CATEGORIES_TYPESCRIPT)'

$(BUILD_DIR):
	mkdir $(BUILD_DIR)

$(BUILD_DIR_TYPESCRIPT): | $(BUILD_DIR)
	mkdir $(BUILD_DIR_TYPESCRIPT)

$(BUILD_OUT_BUNDLE): $(BUILD_IN_BUNDLE) | $(BUILD_DIR)
	@node src/spec/bundle.ts --spec '$(BUILD_IN_BUNDLE_MAIN)' --out '$(BUILD_OUT_BUNDLE)'

$(BUILD_OUT_SCHEMA_JSON): $(BUILD_IN_BUNDLE) | $(BUILD_DIR)
	@node src/spec/lint.ts --bundle '$(BUILD_OUT_BUNDLE)'
	@node src/spec/bundle.ts --spec '$(BUILD_IN_BUNDLE_MAIN)' --out '$(BUILD_OUT_SCHEMA_JSON)'

$(BUILD_OUT_SCHEMA_TYPESCRIPT): $(BUILD_IN_SCHEMA_TYPESCRIPT) | $(BUILD_DIR_TYPESCRIPT)
	@node src/spec/lint.ts --bundle $(BUILD_OUT_BUNDLE)
	@node src/spec/typescript.ts --spec '$(BUILD_OUT_BUNDLE)' --out '$(BUILD_OUT_SCHEMA_TYPESCRIPT)'

clean:
	rm -rf '$(EPHEMERAL_DIR)' '$(BUILD_DIR)'
