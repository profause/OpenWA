package com.rmyndharis.openwa.model;

import java.util.List;

/** A stored message template with {@code {{variable}}} placeholders. Optional fields are {@code null} when absent. */
public record TemplateRecord(
    String id,
    String sessionId,
    String name,
    /** What the template renders to: {@code text} or {@code list}. */
    TemplateType type,
    /** Template body with {@code {{variable}}} placeholders. */
    String body,
    String header,
    String footer,
    /** List button label; only set for a {@code list} template. */
    String buttonText,
    /** List sections and rows; only set for a {@code list} template. */
    List<TemplateListSection> sections,
    /** Reply buttons; only set for a {@code buttons} template. */
    List<TemplateButton> buttons,
    String createdAt,
    String updatedAt) {}
