package com.rmyndharis.openwa.model;

import com.google.gson.annotations.SerializedName;

/** What a stored template renders to. */
public enum TemplateType {
    /** A plain text message (header + body + footer). */
    @SerializedName("text") TEXT,
    /** A WhatsApp List message: a button opening titled sections of selectable rows. */
    @SerializedName("list") LIST,
    /** A WhatsApp reply-buttons message: up to three buttons under a title/body/footer. */
    @SerializedName("buttons") BUTTONS
}
