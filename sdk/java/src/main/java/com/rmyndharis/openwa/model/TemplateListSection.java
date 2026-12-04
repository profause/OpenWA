package com.rmyndharis.openwa.model;

import java.util.List;

/**
 * One titled group of rows of a {@code list} template.
 *
 * <p>{@code title} is optional only for a single-section list; a list with more than one section must
 * title every section.
 */
public record TemplateListSection(String title, List<TemplateListRow> rows) {
    public static Builder builder() {
        return new Builder();
    }

    public static final class Builder {
        private String title;
        private List<TemplateListRow> rows;

        /** Section label. */
        public Builder title(String v) {
            this.title = v;
            return this;
        }

        /** Selectable rows in this section. */
        public Builder rows(List<TemplateListRow> v) {
            this.rows = v;
            return this;
        }

        public TemplateListSection build() {
            return new TemplateListSection(title, rows);
        }
    }
}
