# rn-testing examples

## Form behavior (RT-02, RT-03, RT-06, RT-08)
```tsx
import { render, screen, userEvent } from '@testing-library/react-native';
import { LoginScreen } from '../screens/LoginScreen';
import { login } from '@/api/auth';

jest.mock('@/api/auth'); // boundary mock (RT-07)

describe('LoginScreen', () => {
  beforeEach(() => jest.resetAllMocks());

  it('AC2: shows email error and does not call API', async () => {
    const user = userEvent.setup();
    render(<LoginScreen />); // use the project's custom render if it wraps providers
    await user.type(screen.getByLabelText('Email'), 'not-an-email');
    await user.press(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByText('Invalid email')).toBeOnTheScreen();
    expect(login).not.toHaveBeenCalled();
  });

  it('AC8: disables the button while the request is pending', async () => {
    jest.mocked(login).mockReturnValue(new Promise(() => {})); // never resolves
    const user = userEvent.setup();
    render(<LoginScreen />);
    await user.type(screen.getByLabelText('Email'), 'a@b.co');
    await user.type(screen.getByLabelText('Password'), 'abcdefg1');
    await user.press(screen.getByRole('button', { name: 'Log in' }));
    expect(screen.getByRole('button', { name: 'Log in' })).toBeDisabled();
  });
});
```

## Custom hook
```tsx
import { renderHook, act } from '@testing-library/react-native';
// act is fine here: it wraps a direct state update outside render/events
it('TC5: toggles remember me', () => {
  const { result } = renderHook(() => useRememberMe());
  act(() => result.current.toggle());
  expect(result.current.value).toBe(true);
});
```

## Absence
```tsx
expect(screen.queryByText('Wrong email or password')).not.toBeOnTheScreen();
```
