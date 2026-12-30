import { useState, useRef, useContext, useImperativeHandle, forwardRef, useEffect } from 'react';
import { Context } from '@script/_context';
import strings from '@script/locale';
import Select from 'react-select';
import axios from 'axios';
import EasyEmbed from '@component/EasyEmbed';
import { INITIAL_EMBED_DATA } from '@script/constants';

// Default TempVoice buttons configuration (icon and label are only used for display)
const DEFAULT_BUTTONS = [
    { id: 'name', icon: 'channel', label: 'NAME' },
    { id: 'limit', icon: 'users', label: 'LIMIT' },
    { id: 'privacy', icon: 'lock', label: 'PRIVACY' },
    { id: 'chat', icon: 'chat', label: 'CHAT' },
    { id: 'trust', icon: 'user-plus', label: 'TRUST' },
    { id: 'untrust', icon: 'user-minus', label: 'UNTRUST' },
    { id: 'kick', icon: 'gavel', label: 'KICK' },
    { id: 'region', icon: 'globe', label: 'REGION' },
    { id: 'block', icon: 'user-block', label: 'BLOCK' },
    { id: 'unblock', icon: 'user-unblock', label: 'UNBLOCK' },
    { id: 'claim', icon: 'crown', label: 'CLAIM' },
    { id: 'transfer', icon: 'transfer', label: 'TRANSFER' },
    { id: 'delete', icon: 'trash', label: 'DELETE' },
];

// Default embed data for TempVoice interface
const DEFAULT_INTERFACE_EMBED = {
    ...INITIAL_EMBED_DATA,
    type: 'embed',
    content: '',
    embed: {
        ...INITIAL_EMBED_DATA.embed,
        title: 'TempVoice Interface',
        description:
            'This interface can be used to manage temporary voice channels.\nMore options are available with /voice commands.',
        color: 0xed4c5c,
        footer: {
            text: 'Press the buttons below to use the interface.',
            icon_url: '',
        },
        image: {
            url: '',
        },
    },
};

// Generate canvas image for buttons (returns data URL)
const generateButtonsImage = (canvasRef, buttons) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;

    const ctx = canvas.getContext('2d');
    const enabledButtons = buttons.filter((btn) => btn.enabled);

    // Canvas settings
    const buttonWidth = 100;
    const buttonHeight = 36;
    const buttonGap = 8;
    const buttonsPerRow = 5;
    const padding = 16;

    const rows = Math.ceil(enabledButtons.length / buttonsPerRow);
    const canvasWidth = buttonsPerRow * buttonWidth + (buttonsPerRow - 1) * buttonGap + padding * 2;
    const canvasHeight = rows * buttonHeight + (rows - 1) * buttonGap + padding * 2;

    canvas.width = canvasWidth;
    canvas.height = canvasHeight;

    // Clear canvas
    ctx.clearRect(0, 0, canvasWidth, canvasHeight);

    // Draw buttons
    enabledButtons.forEach((btn, index) => {
        const row = Math.floor(index / buttonsPerRow);
        const col = index % buttonsPerRow;
        const x = padding + col * (buttonWidth + buttonGap);
        const y = padding + row * (buttonHeight + buttonGap);

        // Button background with rounded corners
        ctx.fillStyle = '#4e5058';
        ctx.beginPath();
        ctx.roundRect(x, y, buttonWidth, buttonHeight, 8);
        ctx.fill();

        // Button text (centered)
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 12px Whitney, Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(btn.label, x + buttonWidth / 2, y + buttonHeight / 2);
    });

    return canvas.toDataURL('image/png');
};

// Convert data URL to Blob for upload
const dataURLtoBlob = (dataURL) => {
    const arr = dataURL.split(',');
    const mime = arr[0].match(/:(.*?);/)[1];
    const bstr = atob(arr[1]);
    let n = bstr.length;
    const u8arr = new Uint8Array(n);
    while (n--) {
        u8arr[n] = bstr.charCodeAt(n);
    }
    return new Blob([u8arr], { type: mime });
};

function InterfacePreview({ state, setState, isPremium = true }, ref) {
    const { guild, Toast } = useContext(Context);
    const canvasRef = useRef(null);
    const isInitialMount = useRef(true);
    const [sendChannel, setSendChannel] = useState(null);
    const [isSending, setIsSending] = useState(false);
    const [showPremiumDialog, setShowPremiumDialog] = useState(false);

    // Initialize interface state if not present
    const interfaceState = state.interface || {
        embedData: DEFAULT_INTERFACE_EMBED,
        buttons: DEFAULT_BUTTONS.map((btn) => ({ id: btn.id, enabled: true })),
    };

    // Always use DEFAULT_BUTTONS for display but merge enabled state from saved data
    const buttons = DEFAULT_BUTTONS.map((defaultBtn) => {
        const savedBtn = interfaceState.buttons?.find((b) => b.id === defaultBtn.id);
        return { ...defaultBtn, enabled: savedBtn?.enabled ?? true };
    });

    // Get the embed value (following INITIAL_EMBED_DATA structure)
    const embedValue = interfaceState.embedData || DEFAULT_INTERFACE_EMBED;

    // Generate canvas image and set it as embed image when button enabled states change (skip initial mount)
    const buttonKey = buttons.map((b) => `${b.id}:${b.enabled}`).join(',');
    useEffect(() => {
        if (isInitialMount.current) {
            isInitialMount.current = false;
            return;
        }
        const currentImageUrl = embedValue?.embed?.image?.url;
        const isCanvasImage = currentImageUrl?.startsWith('data:image/png;base64');

        // Auto-generate if there's no image or if it's a canvas-generated image (update on button changes)
        if ((!currentImageUrl || isCanvasImage) && canvasRef.current) {
            const dataUrl = generateButtonsImage(canvasRef, buttons);
            if (dataUrl && dataUrl !== currentImageUrl) {
                setState({
                    ...state,
                    interface: {
                        ...interfaceState,
                        embedData: {
                            ...embedValue,
                            embed: {
                                ...embedValue.embed,
                                image: {
                                    ...embedValue.embed?.image,
                                    url: dataUrl,
                                },
                            },
                        },
                    },
                });
            }
        }
    }, [buttonKey]); // Only trigger when button enabled states change

    const updateInterface = (updates) => {
        setState({
            ...state,
            interface: {
                ...interfaceState,
                ...updates,
            },
        });
    };

    const handleEmbedChange = (newEmbedData) => {
        if (!isPremium) {
            setShowPremiumDialog(true);
            return;
        }
        updateInterface({ embedData: newEmbedData });
    };

    const toggleButton = (buttonId) => {
        if (!isPremium) {
            setShowPremiumDialog(true);
            return;
        }
        // Only save id and enabled status
        const updatedButtons = buttons.map((btn) => ({
            id: btn.id,
            enabled: btn.id === buttonId ? !btn.enabled : btn.enabled,
        }));
        updateInterface({ buttons: updatedButtons });
    };

    // Upload canvas image to CDN (same pattern as EasyEmbed)
    const uploadCanvasImage = async () => {
        const dataUrl = generateButtonsImage(canvasRef, buttons);
        if (!dataUrl) return null;

        const blob = dataURLtoBlob(dataUrl);
        const file = new File([blob], 'tempvoice-buttons.png', { type: 'image/png' });

        const formData = new FormData();
        formData.append('file', file);
        formData.append('id', guild.id);
        formData.append('type', 'guild');
        formData.append('module', 'temp');

        const { data } = await axios.post('/upload', formData, {
            headers: {
                'Content-Type': 'multipart/form-data',
            },
        });

        return data.success; // Returns the CDN URL
    };

    // Expose methods to parent via ref
    useImperativeHandle(
        ref,
        () => ({
            // Upload canvas image to CDN and return the URL
            uploadCanvasImage,
            // Get the canvas as a Blob (for local use)
            getCanvasBlob: () => {
                const dataUrl = generateButtonsImage(canvasRef, buttons);
                if (!dataUrl) return null;
                return dataURLtoBlob(dataUrl);
            },
            // Get enabled button IDs
            getEnabledButtons: () => buttons.filter((btn) => btn.enabled).map((btn) => btn.id),
        }),
        [buttons, guild.id],
    );

    const handleSendInterface = async () => {
        if (!isPremium) {
            setShowPremiumDialog(true);
            return;
        }
        if (!sendChannel) {
            Toast.fire({
                icon: 'error',
                title: strings.temp_select_channel || 'Please select a channel',
            });
            return;
        }

        // Validate that we have buttons enabled
        const enabledButtons = buttons.filter((btn) => btn.enabled);
        if (enabledButtons.length === 0) {
            Toast.fire({
                icon: 'error',
                title: strings.temp_no_buttons_enabled || 'Please enable at least one button',
            });
            return;
        }

        setIsSending(true);
        try {
            const response = await axios.post(`/guilds/${guild.id}/temp/send-interface`, {
                channel_id: sendChannel.value,
            });

            if (response.data.success) {
                Toast.fire({
                    icon: 'success',
                    title: strings.temp_interface_sent || 'Interface sent successfully',
                });
                // Clear the channel selection after successful send
                setSendChannel(null);
            } else {
                throw new Error(response.data.message || 'Unknown error');
            }
        } catch (error) {
            console.error('[TempVoice] Send interface error:', error);
            Toast.fire({
                icon: 'error',
                title: error.response?.data?.message || strings.temp_interface_send_error || 'Failed to send interface',
            });
        } finally {
            setIsSending(false);
        }
    };

    // Just pass the embedValue directly - let the user control the image
    // The canvas preview is only used internally for generating the upload blob

    return (
        <div className="tw-mt-8">
            {/* Premium Upgrade Dialog */}
            {showPremiumDialog && (
                <div className="tw-fixed tw-inset-0 tw-z-50 tw-flex tw-items-center tw-justify-center tw-bg-black/60 tw-backdrop-blur-sm">
                    <div className="tw-mx-4 tw-max-w-md tw-rounded-lg tw-bg-grey-4 tw-p-6 tw-text-center tw-shadow-xl">
                        <h3 className="tw-mb-3 tw-text-xl tw-font-semibold tw-text-white">
                            {strings.temp_premium_feature || 'Premium Feature'}
                        </h3>
                        <p className="tw-mb-6 tw-text-gray-300">
                            {strings.temp_interface_premium_required ||
                                'Upgrade to Premium to customize the control panel for your temporary voice channels.'}
                        </p>
                        <div className="tw-flex tw-justify-center tw-gap-3">
                            <button
                                onClick={() => setShowPremiumDialog(false)}
                                className="tw-w-full tw-rounded-lg tw-border-0 tw-bg-grey-2 tw-px-5 tw-py-2.5 tw-text-sm tw-font-medium tw-text-white tw-transition-colors hover:tw-bg-grey-1"
                            >
                                {strings.cancel || 'Cancel'}
                            </button>
                            <a
                                href="/premium"
                                className="tw-w-full tw-rounded-lg tw-bg-[#5865F2] tw-px-5 tw-py-2.5 tw-text-sm tw-font-medium tw-text-white tw-no-underline tw-transition-colors hover:tw-bg-[#4752C4]"
                            >
                                {strings.upgrade_to_premium || 'Upgrade to Premium'}
                            </a>
                        </div>
                    </div>
                </div>
            )}

            {/* Hidden canvas for generating buttons image */}
            <canvas ref={canvasRef} className="tw-hidden" />
            {/* EasyEmbed with buttons inside the same container */}
            <div className="tw-rounded-lg tw-bg-grey-4 tw-px-4 tw-py-7">
                <div className="tw-px-4">
                    <h3 className="tw-mb-1 tw-text-lg tw-font-medium tw-text-white">
                        {strings.temp_interface_preview || 'Interface Preview'}
                    </h3>
                </div>
                <EasyEmbed
                    value={embedValue}
                    onChange={handleEmbedChange}
                    errors={{}}
                    containerClassNames="!tw-bg-transparent"
                />
                <div className="tw-relative tw-bottom-2 tw-grid tw-w-max tw-grid-cols-5 tw-gap-2 tw-px-4 sm:tw-grid-cols-3">
                    {buttons.map((btn) => (
                        <button
                            key={btn.id}
                            onClick={() => toggleButton(btn.id)}
                            className={`tw-flex tw-min-w-[100px] tw-items-center tw-justify-center tw-rounded-[8px] tw-border-0 tw-bg-[#4e5058] tw-px-5 tw-py-2.5 tw-text-center tw-text-xs tw-font-bold tw-outline-none tw-transition-colors tw-duration-200 tw-ease-in-out hover:tw-bg-[#6d6f78] ${
                                btn.enabled ? 'tw-text-white' : 'tw-text-white tw-opacity-50'
                            }`}
                            title={btn.enabled ? `Click to disable ${btn.label}` : `Click to enable ${btn.label}`}
                        >
                            {btn.label}
                        </button>
                    ))}
                </div>
                <div className="tw-mt-3 tw-px-4">
                    <p className="tw-font-medium tw-text-gray-300">
                        {strings.temp_interface_buttons_hint || 'Press on the buttons to toggle the ones you want'}
                    </p>
                </div>
            </div>

            {/* Send Interface Section */}
            <div className="tw-mt-6 tw-rounded-lg tw-bg-grey-4 tw-px-[20px] tw-py-[24px]">
                <div className="tw-mb-4 tw-flex tw-items-center tw-gap-2">
                    <h3 className="tw-text-sm tw-font-medium tw-text-white">
                        {strings.temp_send_interface || 'Send Interface'}
                    </h3>
                </div>

                <div className="tw-flex tw-items-end tw-gap-3 sm:tw-flex-col sm:tw-items-stretch">
                    <div className="tw-flex-1">
                        <Select
                            classNamePrefix="formselect"
                            placeholder={strings.temp_select_text_channel || 'Select a Text Channel'}
                            value={sendChannel}
                            onChange={setSendChannel}
                            options={
                                guild?.channels
                                    ?.filter((channel) => channel.type === 0)
                                    .map((channel) => ({
                                        value: channel.id,
                                        label: `#${channel.name}`,
                                    })) || []
                            }
                            noOptionsMessage={() => strings.no_option || 'No options'}
                        />
                    </div>
                    <button
                        onClick={handleSendInterface}
                        disabled={isSending || !sendChannel}
                        className="tw-rounded-[5px] tw-border-0 tw-bg-grey-2 tw-px-5 tw-py-2 tw-text-center tw-text-s3 tw-font-medium tw-capitalize tw-text-white tw-outline-none tw-transition-colors tw-duration-200 tw-ease-in-out first-letter:tw-uppercase hover:tw-bg-grey-1 sm:tw-w-full sm:tw-px-4 sm:tw-py-2"
                    >
                        {strings.temp_send_interface_button || 'Send'}
                    </button>
                </div>
            </div>
        </div>
    );
}

export default forwardRef(InterfacePreview);
