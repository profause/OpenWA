package com.rmyndharis.openwa.model;

/**
 * One reply button of a {@code buttons} template.
 *
 * <p>{@code id} is optional: the engine generates one when it is omitted.
 */
public record TemplateButton(String id, String body) {
    public static Builder builder() {
        return new Builder();
    }

    public static final class Builder {
        private String id;
        private String body;

        /** Id echoed back when this button is tapped. Omit to let the engine generate one. */
        public Builder id(String v) {
            this.id = v;
            return this;
        }

        /** Label shown on the button. */
        public Builder body(String v) {
            this.body = v;
            return this;
        }

        public TemplateButton build() {
            return new TemplateButton(id, body);
        }
    }
}
