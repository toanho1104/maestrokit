import React from 'react';
import {
  useAuth,
} from '@/features/auth';
import { Button } from '../../../components/Button';

export default function LoginScreen() {
  const auth = useAuth();
  return <Button title={String(auth)} />;
}
