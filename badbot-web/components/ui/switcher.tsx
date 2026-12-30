import * as React from 'react';
import * as SwitchPrimitives from '@radix-ui/react-switch';

// not ready yet

const Switch = React.forwardRef<
    React.ElementRef<typeof SwitchPrimitives.Root>,
    React.ComponentPropsWithoutRef<typeof SwitchPrimitives.Root>
>(({ className, ...props }, ref) => (
    <SwitchPrimitives.Root
        className={
            'tw-inline-flex tw-h-[24px] tw-w-11 tw-shrink-0 tw-cursor-pointer tw-items-center tw-rounded-full tw-p-0 tw-shadow-sm tw-transition-all focus-visible:tw-outline-none focus-visible:tw-ring-2 focus-visible:tw-ring-green-400 focus-visible:tw-ring-offset-2 focus-visible:tw-ring-offset-green-400 disabled:tw-cursor-not-allowed disabled:tw-opacity-50 data-[state=checked]:tw-bg-white data-[state=unchecked]:tw-bg-grey-icon'
        }
        {...props}
        ref={ref}
    >
        <SwitchPrimitives.Thumb
            className={
                'tw-h-5 tw-w-5 tw-rounded-full tw-bg-red-500 tw-shadow-lg tw-transition-transform data-[state=checked]:tw-mr-1 data-[state=unchecked]:tw-ml-1 data-[state=checked]:tw-translate-x-5 data-[state=unchecked]:-tw-translate-x-0'
            }
        />
    </SwitchPrimitives.Root>
));
Switch.displayName = SwitchPrimitives.Root.displayName;

export { Switch };
