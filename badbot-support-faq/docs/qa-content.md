# Writing Q&A content

[Back to the BadBot Support FAQ README](../README.md)

## Overview

This documentation covers the structure and usage of `menu.json` and the individual section JSON files. The `menu.json` file defines the sections, while each section's JSON file provides the content for that section. By following this structure, you can easily manage and display content in your application.

## `menu.json`

The `menu.json` file contains an object with keys representing different sections. Each section has the following properties:

- `label`: The displayed name of the section.
- `emoji`: The emoji displayed before the name.
- `isModule`: A boolean indicating if the section is a module.
- `path`: The path for the section's documentation. It can be a string, `false`, or omitted.

### Example

```json
{
  "mod_actions": {
    "label": "Mod Actions",
    "emoji": "<:1_:1254125059614703687>",
    "isModule": true,
    "path": false
  },
  "premium": {
    "label": "Premium & Payment Issues",
    "emoji": "<:1_:1254125059614703687>"
  }
}
```

### Explanation

- **`label`**: This is the name displayed for the section.
- **`emoji`**: This emoji is displayed before the section name.
- **`isModule`**: This boolean indicates if the section is considered a module.
- **`path`**:
  - If `false`, it means there are no documents for this section.
  - If omitted, the key is used as the path for the documentation link.
  - If a string, it is used as the path for the documentation link.

## Section JSON Files

Each section defined in `menu.json` has a corresponding JSON file containing an array of objects. Each object has the following properties:

- `type`: The type of content (`field` or `text`).
- `question`: The title of the embed.
- `values`: The content of the embed.

### Types of Content

#### Field Type

For objects of type `field`, the `values` property is an array of objects with the following properties:

- `label`: The label for the field.
- `values`: The value for the field, which can be a string or an array.

If `values` is an array, it will be displayed as a list. The default list type is numeric (`1., 2., ...`). You can specify the list type with the `marker` property, which can be `bullet` or `numeric`.

##### Example

```json
[
  {
    "type": "field",
    "question": "Field Example",
    "values": [
      {
        "label": "First Field", // title
        "values": "This is a string values" // content
      },
      {
        "label": "Second Field", // title
        "values": ["Item 1", "Item 2"], // content (as list)
        "marker": "bullet" // list type (bullet or numeric)
      }
    ]
  }
]
```

##### Output

```
First Field (title)
 This is a string value

Second Field
 - Item 1
 - Item 2
```

#### Text Type

For objects of type `text`, the `values` property can be:

- An array of strings.
- An array of objects.
- A combination of strings and objects.

The `marker` property can be used to specify the list type (`bullet` or `numeric`).

Each object in the `values` array has the following properties:

- `text`: The main text content.
- `marker`: The list type for the values.
- `values`: An array of strings to be listed.

##### Example

```json
[
  {
    "type": "text",
    "question": "Text Example",
    "marker": "numeric",
    "values": [
      "This is a string",
      {
        "text": "This is an object with values",
        "marker": "bullet",
        "values": ["Bullet 1", "Bullet 2"]
      }
    ]
  }
]
```

##### Output

```
1. This is a string
2. This is an object with values
   - Bullet 1
   - Bullet 2
```

### Explanation

- **`type`**: Specifies whether the content is a `field` or `text`.
- **`question`**: The title of the embed.
- **`values`**:
  - For `field` type: An array of objects with `label` and `values` properties.
  - For `text` type: Can be an array of strings, objects, or a mix of both.
- **`marker`**: Specifies the list type (`bullet` or `numeric`). Applies to both `field` and `text` types.
- **`{botName}`**: You can write the word `{botName}` in any text, and it will be automatically replaced with the name of the bot.
