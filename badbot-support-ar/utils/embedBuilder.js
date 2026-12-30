class EmbedBuilder {
  constructor(client) {
    this.client = client;
    this.defaultColor = 0x5865f2;
  }

  createBaseEmbed({
    title = '',
    description = '',
    color = this.defaultColor,
    fields = [],
    includeTimestamp = true,
    includeFooter = true,
    footerText = null,
    footerIconURL = null,
    thumbnailURL = null,
    imageURL = null,
    author = null
  }) {
    const embed = {
      title,
      description,
      color,
      fields
    };

    if (includeTimestamp) {
      embed.timestamp = new Date();
    }

    if (includeFooter) {
      embed.footer = {
        text: footerText || this.client.user.username,
        icon_url: footerIconURL || this.client.user.displayAvatarURL({ dynamic: false })
      };
    }

    if (thumbnailURL) {
      embed.thumbnail = { url: thumbnailURL };
    }

    if (imageURL) {
      embed.image = { url: imageURL };
    }

    if (author) {
      embed.author = author;
    }

    return embed;
  }

  createErrorEmbed(message, details = null) {
    const fields = details ? [{ name: 'Details', value: details, inline: false }] : [];
    
    return this.createBaseEmbed({
      title: '❌ Error',
      description: message,
      color: 0xff0000,
      fields
    });
  }

  createSuccessEmbed(message, details = null) {
    const fields = details ? [{ name: 'Details', value: details, inline: false }] : [];
    
    return this.createBaseEmbed({
      title: '✅ Success',
      description: message,
      color: 0x00ff00,
      fields
    });
  }

  createInfoEmbed(title, description, fields = []) {
    return this.createBaseEmbed({
      title,
      description,
      color: 0x0099ff,
      fields
    });
  }
}

module.exports = EmbedBuilder;