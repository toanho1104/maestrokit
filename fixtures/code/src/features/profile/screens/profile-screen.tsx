import React from 'react';
import { useAuth } from '@/features/auth/use-auth';
import Card from '@/components/card';

export default function ProfileScreen() {
  useAuth();
  return <Card />;
}
