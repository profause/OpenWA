import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { MaxCodePoints } from '../../../common/validation/max-code-points';
import { NoNulCharacter } from '../../../common/validation/no-nul-character';
import { ToStrictString } from '../../../common/utils/strict-boolean';
import { TemplateButton, TemplateListSection, TemplateType } from '../entities/template.entity';

const NAME_MAX_LENGTH = 100;
const BODY_MAX_LENGTH = 4096;
const HEADER_FOOTER_MAX_LENGTH = 1024;

/**
 * WhatsApp's limits for a List message. whatsapp-web.js validates none of them and drops or truncates
 * what exceeds them, so they are enforced here to answer a truthful 400 instead.
 */
const LIST_BUTTON_TEXT_MAX_LENGTH = 20;
const LIST_SECTION_TITLE_MAX_LENGTH = 24;
const LIST_ROW_TITLE_MAX_LENGTH = 24;
const LIST_ROW_DESCRIPTION_MAX_LENGTH = 72;
const LIST_ROW_ID_MAX_LENGTH = 200;
const LIST_SECTIONS_MAX = 10;
const LIST_ROWS_PER_SECTION_MAX = 10;

/** WhatsApp truncates a reply button's label to 20 characters and shows at most three buttons. */
const BUTTON_BODY_MAX_LENGTH = 20;
const BUTTONS_MAX = 3;
const BUTTON_ID_MAX_LENGTH = 200;

export class TemplateListRowDto {
  @ApiPropertyOptional({
    description: 'Id echoed back when this row is picked. Omit to let the engine generate one.',
    example: 'ship-standard',
    maxLength: LIST_ROW_ID_MAX_LENGTH,
  })
  @IsOptional()
  @ToStrictString()
  @IsString()
  @MaxLength(LIST_ROW_ID_MAX_LENGTH)
  @NoNulCharacter()
  id?: string;

  @ApiProperty({ description: 'Row label', example: 'Standard shipping', maxLength: LIST_ROW_TITLE_MAX_LENGTH })
  @ToStrictString()
  @IsString()
  @IsNotEmpty()
  @MaxLength(LIST_ROW_TITLE_MAX_LENGTH)
  @NoNulCharacter()
  title!: string;

  @ApiPropertyOptional({
    description: 'Second line shown under the row label',
    example: 'Arrives in 3-5 days',
    maxLength: LIST_ROW_DESCRIPTION_MAX_LENGTH,
  })
  @IsOptional()
  @ToStrictString()
  @IsString()
  @MaxLength(LIST_ROW_DESCRIPTION_MAX_LENGTH)
  @NoNulCharacter()
  description?: string;
}

export class TemplateListSectionDto {
  @ApiPropertyOptional({
    description:
      'Section label. Optional only when the list has a single section; more than one section must be titled.',
    example: 'Delivery options',
    maxLength: LIST_SECTION_TITLE_MAX_LENGTH,
  })
  @IsOptional()
  @ToStrictString()
  @IsString()
  @MaxLength(LIST_SECTION_TITLE_MAX_LENGTH)
  @NoNulCharacter()
  title?: string;

  @ApiProperty({
    description: 'Selectable rows in this section',
    type: [TemplateListRowDto],
    maxItems: LIST_ROWS_PER_SECTION_MAX,
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(LIST_ROWS_PER_SECTION_MAX)
  @ValidateNested({ each: true })
  @Type(() => TemplateListRowDto)
  rows!: TemplateListRowDto[];
}

export class TemplateButtonDto {
  @ApiPropertyOptional({
    description: 'Id echoed back when this button is tapped. Omit to let the engine generate one.',
    example: 'track-order',
    maxLength: BUTTON_ID_MAX_LENGTH,
  })
  @IsOptional()
  @ToStrictString()
  @IsString()
  @MaxLength(BUTTON_ID_MAX_LENGTH)
  @NoNulCharacter()
  id?: string;

  @ApiProperty({ description: 'Label shown on the button', example: 'Track order', maxLength: BUTTON_BODY_MAX_LENGTH })
  @ToStrictString()
  @IsString()
  @IsNotEmpty()
  @MaxLength(BUTTON_BODY_MAX_LENGTH)
  @NoNulCharacter()
  body!: string;
}

export class CreateTemplateDto {
  @ApiProperty({
    description: 'Unique template name within the session',
    example: 'order-confirmation',
    maxLength: NAME_MAX_LENGTH,
  })
  @ToStrictString()
  @IsString()
  @IsNotEmpty()
  @MaxCodePoints(NAME_MAX_LENGTH)
  @NoNulCharacter()
  name!: string;

  @ApiPropertyOptional({
    description:
      "What the template renders to. 'text' (default) sends a plain text message; 'list' sends a " +
      "WhatsApp List message (requires `buttonText` and `sections`); 'buttons' sends up to three reply " +
      'buttons (requires `buttons`). The interactive types are whatsapp-web.js only.',
    enum: TemplateType,
    default: TemplateType.TEXT,
  })
  @IsOptional()
  @IsEnum(TemplateType)
  type?: TemplateType;

  @ApiProperty({
    description: 'Template body with {{variable}} placeholders',
    example: 'Hi {{customer}}, your order {{orderId}} has shipped.',
    maxLength: BODY_MAX_LENGTH,
  })
  @ToStrictString()
  @IsString()
  @IsNotEmpty()
  @MaxLength(BODY_MAX_LENGTH)
  @NoNulCharacter()
  body!: string;

  @ApiPropertyOptional({
    description:
      'Optional header text, prepended to the rendered body. For a `list` or `buttons` template this is the message title.',
    example: 'OpenWA Store',
    maxLength: HEADER_FOOTER_MAX_LENGTH,
  })
  @IsOptional()
  @ToStrictString()
  @IsString()
  @MaxLength(HEADER_FOOTER_MAX_LENGTH)
  @NoNulCharacter()
  header?: string;

  @ApiPropertyOptional({
    description: 'Optional footer text, appended to the rendered body',
    example: 'Reply STOP to unsubscribe.',
    maxLength: HEADER_FOOTER_MAX_LENGTH,
  })
  @IsOptional()
  @ToStrictString()
  @IsString()
  @MaxLength(HEADER_FOOTER_MAX_LENGTH)
  @NoNulCharacter()
  footer?: string;

  @ApiPropertyOptional({
    description: "Label of the button that opens a `list` template's sections. Required for `list`.",
    example: 'Choose an option',
    maxLength: LIST_BUTTON_TEXT_MAX_LENGTH,
  })
  // Only meaningful for a list; a text template that carries one is rejected by the service.
  @IsOptional()
  @ToStrictString()
  @IsString()
  @IsNotEmpty()
  @MaxLength(LIST_BUTTON_TEXT_MAX_LENGTH)
  @NoNulCharacter()
  buttonText?: string;

  @ApiPropertyOptional({
    description: 'Titled sections of rows for a `list` template. Required for `list`.',
    type: [TemplateListSectionDto],
    maxItems: LIST_SECTIONS_MAX,
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(LIST_SECTIONS_MAX)
  @ValidateNested({ each: true })
  @Type(() => TemplateListSectionDto)
  sections?: TemplateListSectionDto[];

  @ApiPropertyOptional({
    description: 'Reply buttons of a `buttons` template (1-3). Required for `buttons`.',
    type: [TemplateButtonDto],
    maxItems: BUTTONS_MAX,
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(BUTTONS_MAX)
  @ValidateNested({ each: true })
  @Type(() => TemplateButtonDto)
  buttons?: TemplateButtonDto[];
}

export class UpdateTemplateDto {
  @ApiPropertyOptional({ description: 'Template name', maxLength: NAME_MAX_LENGTH })
  // Not @IsOptional: that also skips null, which then reaches the NOT NULL column as a 500.
  @ValidateIf((o: UpdateTemplateDto) => o.name !== undefined)
  @ToStrictString()
  @IsString()
  @IsNotEmpty()
  @MaxCodePoints(NAME_MAX_LENGTH)
  @NoNulCharacter()
  name?: string;

  @ApiPropertyOptional({
    description:
      "What the template renders to. Changing to 'list' requires `buttonText` and `sections`; changing " +
      "to 'buttons' requires `buttons`.",
    enum: TemplateType,
  })
  @IsOptional()
  @IsEnum(TemplateType)
  type?: TemplateType;

  @ApiPropertyOptional({ description: 'Template body with {{variable}} placeholders', maxLength: BODY_MAX_LENGTH })
  @ValidateIf((o: UpdateTemplateDto) => o.body !== undefined)
  @ToStrictString()
  @IsString()
  @IsNotEmpty()
  @MaxLength(BODY_MAX_LENGTH)
  @NoNulCharacter()
  body?: string;

  @ApiPropertyOptional({ description: 'Optional header text', maxLength: HEADER_FOOTER_MAX_LENGTH })
  @IsOptional()
  @ToStrictString()
  @IsString()
  @MaxLength(HEADER_FOOTER_MAX_LENGTH)
  @NoNulCharacter()
  header?: string;

  @ApiPropertyOptional({ description: 'Optional footer text', maxLength: HEADER_FOOTER_MAX_LENGTH })
  @IsOptional()
  @ToStrictString()
  @IsString()
  @MaxLength(HEADER_FOOTER_MAX_LENGTH)
  @NoNulCharacter()
  footer?: string;

  @ApiPropertyOptional({
    description: "Label of the button that opens a `list` template's sections",
    maxLength: LIST_BUTTON_TEXT_MAX_LENGTH,
  })
  @IsOptional()
  @ToStrictString()
  @IsString()
  @IsNotEmpty()
  @MaxLength(LIST_BUTTON_TEXT_MAX_LENGTH)
  @NoNulCharacter()
  buttonText?: string;

  @ApiPropertyOptional({
    description: 'Titled sections of rows for a `list` template',
    type: [TemplateListSectionDto],
    maxItems: LIST_SECTIONS_MAX,
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(LIST_SECTIONS_MAX)
  @ValidateNested({ each: true })
  @Type(() => TemplateListSectionDto)
  sections?: TemplateListSectionDto[];

  @ApiPropertyOptional({
    description: 'Reply buttons of a `buttons` template (1-3)',
    type: [TemplateButtonDto],
    maxItems: BUTTONS_MAX,
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(BUTTONS_MAX)
  @ValidateNested({ each: true })
  @Type(() => TemplateButtonDto)
  buttons?: TemplateButtonDto[];
}

export class TemplateResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  sessionId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ enum: TemplateType })
  type!: TemplateType;

  @ApiProperty()
  body!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  header?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  footer?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: "List button label (only for type 'list')" })
  buttonText?: string | null;

  @ApiPropertyOptional({
    type: 'array',
    items: { type: 'object' },
    nullable: true,
    description: "List sections and rows (only for type 'list')",
  })
  sections?: TemplateListSection[] | null;

  @ApiPropertyOptional({
    type: 'array',
    items: { type: 'object' },
    nullable: true,
    description: "Reply buttons (only for type 'buttons')",
  })
  buttons?: TemplateButton[] | null;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;
}
