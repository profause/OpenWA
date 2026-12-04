package com.rmyndharis.openwa.model;

/**
 * One selectable row of a {@code list} template.
 *
 * <p>{@code id} is optional: the engine generates one when it is omitted.
 */
public record TemplateListRow(String id, String title, String description) {
    public static Builder builder() {
        return new Builder();
    }

    public static final class Builder {
        private String id;
        private String title;
        private String description;

        /** Id echoed back when this row is picked. Omit to let the engine generate one. */
        public Builder id(String v) {
            this.id = v;
            return this;
        }

        /** Row label. */
        public Builder title(String v) {
            this.title = v;
            return this;
        }

        /** Second line shown under the row label. */
        public Builder description(String v) {
            this.description = v;
            return this;
        }

        public TemplateListRow build() {
            return new TemplateListRow(id, title, description);
        }
    }
}
