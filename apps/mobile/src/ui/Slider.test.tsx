import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen } from '@testing-library/react-native';
import { renderWithProviders } from '../test/render';
import { RangeSlider, valueAt } from './Slider';

const SCALE = { min: 500, max: 9000, step: 100 };

describe('valueAt', () => {
  it('rounds to the step and stays on the track', () => {
    expect(valueAt(0, 300, SCALE)).toBe(500);
    expect(valueAt(150, 300, SCALE)).toBe(4800);
    expect(valueAt(999, 300, SCALE)).toBe(9000);
    expect(valueAt(-5, 300, SCALE)).toBe(500);
    expect(valueAt(10, 0, SCALE)).toBe(500);
  });
});

describe('RangeSlider for screen readers', () => {
  const act = (id: string, actionName: string) =>
    fireEvent(screen.getByTestId(id), 'accessibilityAction', { nativeEvent: { actionName } });

  it('moves a handle by the bigger step and never past the other one', async () => {
    const onChange = jest.fn();
    await renderWithProviders(
      <RangeSlider
        testKey="price"
        low={1500}
        high={1800}
        scale={SCALE}
        accessibilityStep={500}
        labels={{ low: 'Cena od', high: 'Cena do' }}
        spoken={(value) => `${value} korun`}
        onChange={onChange}
      />,
    );
    expect(screen.getByRole('adjustable', { name: 'Cena od' })).toHaveAccessibilityValue({
      text: '1500 korun',
    });
    await act('slider-price-low', 'decrement');
    expect(onChange).toHaveBeenLastCalledWith(1000, 1800);
    await act('slider-price-low', 'increment');
    expect(onChange).toHaveBeenLastCalledWith(1800, 1800);
    await act('slider-price-high', 'increment');
    expect(onChange).toHaveBeenLastCalledWith(1500, 2300);
  });
});
