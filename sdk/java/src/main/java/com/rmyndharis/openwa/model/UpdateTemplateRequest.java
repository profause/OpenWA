package com.rmyndharis.openwa.model;

import java.util.List;

/** Request body for updating a template. Every field is optional; {@code null} fields are omitted from the payload. */
public record UpdateTemplateRequest(
    String name,
    TemplateType type,
    String body,
    String header,
    String footer,
    String buttonText,
    List<TemplateListSection> sections,
    List<TemplateButton> buttons) {
    public static Builder builder() {
        return new Builder();
    }

    public static final class Builder {
        private String name;
        private TemplateType type;
        private String body;
        private String header;
        private String footer;
        private String buttonText;
        private List<TemplateListSection> sections;
        private List<TemplateButton> buttons;

        /** Unique template name within the session. */
        public Builder name(String v) {
            this.name = v;
            return this;
        }

        /** {@code text} or {@code list}. */
        public Builder type(TemplateType v) {
            this.type = v;
            return this;
        }

        /** Template body with {@code {{variable}}} placeholders. */
        public Builder body(String v) {
            this.body = v;
            return this;
        }

        public Builder header(String v) {
            this.header = v;
            return this;
        }

        public Builder footer(String v) {
            this.footer = v;
            return this;
        }

        /** Label of the button that opens a {@code list} template's sections. */
        public Builder buttonText(String v) {
            this.buttonText = v;
            return this;
        }

        /** Titled sections of rows for a {@code list} template. */
        public Builder sections(List<TemplateListSection> v) {
            this.sections = v;
            return this;
        }

        /** Reply buttons (1-3) for a {@code buttons} template. */
        public Builder buttons(List<TemplateButton> v) {
            this.buttons = v;
            return this;
        }

        public UpdateTemplateRequest build() {
            return new UpdateTemplateRequest(name, type, body, header, footer, buttonText, sections, buttons);
        }
    }
}
